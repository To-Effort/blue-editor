// Typora 风格语法的 TipTap 扩展：高亮标记、YAML 元数据、目录占位、脚注引用与定义、表格列对齐

import { Mark, mergeAttributes, Node } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { decodeRawHtmlB64 } from '../services/markdown';

/** ==高亮==：行内标记，输入 ==文字== 即时转换，字母大小写不敏感 */
export const Highlight = Mark.create({
  name: 'highlight',

  addAttributes() {
    return {
      markup: { default: '==', rendered: false },
    };
  },

  parseHTML() {
    return [
      { tag: 'mark[data-type="highlight"]' },
      { tag: 'mark' },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ['mark', mergeAttributes(HTMLAttributes, { 'data-type': 'highlight' }), 0];
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Shift-H': () => this.editor.commands.toggleMark(this.name),
    };
  },
});

/** Typora 扩展语法的通用行内 Mark：^上标^、~下标~、++下划线++。
 *  parseHTML 精确匹配 data-type，避免与脚注 <sup data-type="footnote-ref"> 串味。 */
function createTyporaMark(name: 'superscript' | 'subscript' | 'underline', tag: 'sup' | 'sub' | 'u', shortcut: string) {
  return Mark.create({
    name,
    parseHTML() {
      return [{ tag: `${tag}[data-type="${name}"]` }];
    },
    renderHTML({ HTMLAttributes }) {
      return [tag, mergeAttributes(HTMLAttributes, { 'data-type': name }), 0];
    },
    addKeyboardShortcuts() {
      return { [shortcut]: () => this.editor.commands.toggleMark(name) };
    },
  });
}

export const Superscript = createTyporaMark('superscript', 'sup', 'Mod-Shift-.');
export const Subscript = createTyporaMark('subscript', 'sub', 'Mod-Shift-,');
export const Underline = createTyporaMark('underline', 'u', 'Mod-Shift-U');

/** YAML front matter：文档开头 --- 包裹的元数据，提供轻量的原位编辑 */
export const FrontMatter = Node.create({
  name: 'frontMatter',
  group: 'block',
  atom: true,
  selectable: true,
  isolating: true,

  addAttributes() {
    return {
      raw: {
        default: '',
        parseHTML: (el: HTMLElement) => decodeRawHtmlB64(el.getAttribute('data-raw-b64') || '') || el.getAttribute('data-raw') || '',
        renderHTML: (attrs: Record<string, unknown>) => ({ 'data-raw': String(attrs.raw ?? '') }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="front-matter"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'front-matter', class: 'front-matter-block' })];
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      let current = node;
      const dom = document.createElement('div');
      dom.className = 'front-matter-block';
      dom.contentEditable = 'false';

      const head = document.createElement('div');
      head.className = 'front-matter-head';
      head.textContent = 'YAML 元数据';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'front-matter-edit';
      editBtn.textContent = '编辑';
      editBtn.title = '编辑 YAML front matter';

      const pre = document.createElement('pre');
      pre.className = 'front-matter-source';
      const renderPre = () => {
        const lines = String(current.attrs.raw || '').split('\n');
        pre.textContent = lines.slice(0, 6).join('\n') + (lines.length > 6 ? '\n…' : '');
      };
      renderPre();

      const textarea = document.createElement('textarea');
      textarea.className = 'front-matter-input hidden';
      textarea.spellcheck = false;
      textarea.setAttribute('aria-label', 'YAML 元数据');

      const commit = () => {
        const pos = typeof getPos === 'function' ? getPos() : null;
        if (pos === null || pos === undefined) return;
        const raw = textarea.value;
        if (raw === current.attrs.raw) { exit(); return; }
        const tr = closeHistory(editor.state.tr).setTime(0);
        editor.view.dispatch(tr.setNodeMarkup(pos, undefined, { ...current.attrs, raw }));
      };
      const exit = () => {
        textarea.classList.add('hidden');
        pre.classList.remove('hidden');
        editBtn.textContent = '编辑';
        renderPre();
      };

      editBtn.addEventListener('mousedown', e => e.preventDefault());
      editBtn.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        if (!textarea.classList.contains('hidden')) { commit(); return; }
        pre.classList.add('hidden');
        textarea.classList.remove('hidden');
        textarea.value = String(current.attrs.raw || '');
        editBtn.textContent = '完成';
        textarea.focus();
      });
      textarea.addEventListener('input', () => {
        // 实时写回文档，避免切换标签时丢失未提交的元数据。
        const pos = typeof getPos === 'function' ? getPos() : null;
        if (pos === null || pos === undefined) return;
        const raw = textarea.value;
        if (raw === current.attrs.raw) return;
        const tr = closeHistory(editor.state.tr).setTime(0);
        editor.view.dispatch(tr.setNodeMarkup(pos, undefined, { ...current.attrs, raw }));
      });
      textarea.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); textarea.value = String(current.attrs.raw || ''); exit(); }
      });

      head.append(editBtn);
      dom.append(head, pre, textarea);

      return {
        dom,
        stopEvent: (event) => !!(event.target as HTMLElement | null)?.closest('button, textarea'),
        ignoreMutation: () => true,
        update(updated) {
          if (updated.type.name !== 'frontMatter') return false;
          current = updated;
          renderPre();
          return true;
        },
      };
    };
  },
});

/** [TOC]：目录占位块，按当前文档标题实时渲染并支持点击跳转 */
export const Toc = Node.create({
  name: 'toc',
  group: 'block',
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      markup: { default: '[TOC]', rendered: false },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="toc"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'toc', class: 'toc-block' })];
  },

  addNodeView() {
    return ({ editor }) => {
      const dom = document.createElement('div');
      dom.className = 'toc-block';
      dom.contentEditable = 'false';

      const render = () => {
        const items: { level: number; text: string; pos: number }[] = [];
        editor.state.doc.descendants((node, pos) => {
          if (node.type.name === 'heading' && node.textContent.trim()) {
            items.push({ level: Number(node.attrs.level || 1), text: node.textContent.trim(), pos });
          }
        });
        dom.replaceChildren();
        if (!items.length) {
          const empty = document.createElement('span');
          empty.className = 'toc-empty';
          empty.textContent = '目录：正文中添加标题后自动显示';
          dom.append(empty);
          return;
        }
        const title = document.createElement('strong');
        title.textContent = '目录';
        dom.append(title);
        const list = document.createElement('ol');
        for (const item of items) {
          const li = document.createElement('li');
          li.className = `toc-l${item.level}`;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = item.text;
          btn.title = '跳转到该章节';
          btn.addEventListener('mousedown', e => e.preventDefault());
          btn.addEventListener('click', e => {
            e.preventDefault();
            e.stopPropagation();
            editor.chain().focus().setTextSelection(Math.min(item.pos + 1, editor.state.doc.content.size)).run();
            editor.commands.scrollIntoView();
          });
          li.append(btn);
          list.append(li);
        }
        dom.append(list);
      };
      render();
      editor.on('update', render);
      return {
        dom,
        stopEvent: (event) => !!(event.target as HTMLElement | null)?.closest('button'),
        ignoreMutation: () => true,
        destroy() { editor.off('update', render); },
      };
    };
  },
});

/** [^label] 脚注引用：显示序号，点击跳到对应定义 */
export const FootnoteRef = Node.create({
  name: 'footnoteRef',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      label: {
        default: '',
        parseHTML: (el: HTMLElement) => el.getAttribute('data-label') || '',
        renderHTML: (attrs: Record<string, unknown>) => ({ 'data-label': String(attrs.label ?? '') }),
      },
      index: {
        default: 1,
        parseHTML: (el: HTMLElement) => Number(el.getAttribute('data-index') || 1),
        renderHTML: (attrs: Record<string, unknown>) => ({ 'data-index': String(attrs.index ?? 1) }),
      },
    };
  },

  parseHTML() { return [{ tag: 'sup[data-type="footnote-ref"]' }]; },

  renderHTML({ HTMLAttributes }) {
    return ['sup', mergeAttributes(HTMLAttributes, { 'data-type': 'footnote-ref', class: 'footnote-ref' })];
  },

  addNodeView() {
    return ({ node, editor }) => {
      const dom = document.createElement('sup');
      dom.className = 'footnote-ref';
      dom.textContent = String(node.attrs.index || 1);
      dom.title = `脚注：${node.attrs.label || ''}`;
      dom.addEventListener('mousedown', e => e.preventDefault());
      dom.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        let target = -1;
        editor.state.doc.descendants((n, pos) => {
          if (target < 0 && n.type.name === 'footnoteDef' && n.attrs.label === node.attrs.label) target = pos;
        });
        if (target >= 0) {
          editor.chain().focus().setTextSelection(Math.min(target + 1, editor.state.doc.content.size)).run();
          editor.commands.scrollIntoView();
        }
      });
      return {
        dom,
        stopEvent: () => true,
        ignoreMutation: () => true,
        update(updated) {
          if (updated.type.name !== 'footnoteRef') return false;
          dom.textContent = String(updated.attrs.index || 1);
          return true;
        },
      };
    };
  },
});

/** [^label]: 内容 脚注定义块 */
export const FootnoteDef = Node.create({
  name: 'footnoteDef',
  group: 'block',
  atom: true,
  selectable: true,
  isolating: true,

  addAttributes() {
    return {
      label: {
        default: '',
        parseHTML: (el: HTMLElement) => el.getAttribute('data-label') || '',
        renderHTML: (attrs: Record<string, unknown>) => ({ 'data-label': String(attrs.label ?? '') }),
      },
      index: {
        default: 1,
        parseHTML: (el: HTMLElement) => Number(el.getAttribute('data-index') || 1),
        renderHTML: (attrs: Record<string, unknown>) => ({ 'data-index': String(attrs.index ?? 1) }),
      },
      text: {
        default: '',
        parseHTML: (el: HTMLElement) => decodeRawHtmlB64(el.getAttribute('data-text-b64') || '') || el.getAttribute('data-text') || '',
        renderHTML: (attrs: Record<string, unknown>) => ({ 'data-text': String(attrs.text ?? '') }),
      },
    };
  },

  parseHTML() { return [{ tag: 'div[data-type="footnote-def"]' }]; },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'footnote-def', class: 'footnote-def' })];
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      let current = node;
      const dom = document.createElement('div');
      dom.className = 'footnote-def';
      dom.contentEditable = 'false';
      const badge = document.createElement('span');
      badge.className = 'footnote-def-badge';
      badge.textContent = `[^${node.attrs.label || ''}]:`;
      const text = document.createElement('span');
      text.className = 'footnote-def-text';
      const input = document.createElement('textarea');
      input.className = 'footnote-def-input hidden';
      input.rows = 2;
      input.spellcheck = false;
      input.setAttribute('aria-label', '脚注内容');
      const renderText = () => { text.textContent = String(current.attrs.text || ''); };
      renderText();
      const commit = () => {
        const pos = typeof getPos === 'function' ? getPos() : null;
        if (pos === null || pos === undefined) return;
        const value = input.value;
        if (value === current.attrs.text) { exit(); return; }
        const tr = closeHistory(editor.state.tr).setTime(0);
        editor.view.dispatch(tr.setNodeMarkup(pos, undefined, { ...current.attrs, text: value }));
      };
      const exit = () => {
        input.classList.add('hidden');
        text.classList.remove('hidden');
        renderText();
      };
      text.addEventListener('mousedown', e => e.preventDefault());
      text.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        input.classList.remove('hidden');
        text.classList.add('hidden');
        input.value = String(current.attrs.text || '');
        input.focus();
      });
      input.addEventListener('input', () => {
        const pos = typeof getPos === 'function' ? getPos() : null;
        if (pos === null || pos === undefined) return;
        const value = input.value;
        if (value === current.attrs.text) return;
        const tr = closeHistory(editor.state.tr).setTime(0);
        editor.view.dispatch(tr.setNodeMarkup(pos, undefined, { ...current.attrs, text: value }));
      });
      input.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); input.value = String(current.attrs.text || ''); exit(); }
      });
      dom.append(badge, text, input);
      return {
        dom,
        stopEvent: (event) => !!(event.target as HTMLElement | null)?.closest('textarea'),
        ignoreMutation: () => true,
        update(updated) {
          if (updated.type.name !== 'footnoteDef') return false;
          current = updated;
          badge.textContent = `[^${updated.attrs.label || ''}]:`;
          renderText();
          return true;
        },
      };
    };
  },
});

/** 给表格单元格增加 align 属性，让 | :--- | ---: | 的列对齐往返无损 */
function alignAttributes() {
  return {
    align: {
      default: null,
      parseHTML: (el: HTMLElement) => {
        const style = el.getAttribute('style') || '';
        const match = style.match(/text-align\s*:\s*(left|center|right)/i);
        return match ? match[1].toLowerCase() : (el.getAttribute('align') || null);
      },
      renderHTML: (attrs: Record<string, unknown>) => attrs.align ? { style: `text-align:${attrs.align}` } : {},
    },
  };
}

export function extendTableAlignment<T extends { extend: (options: Record<string, unknown>) => unknown }>(extension: T): T {
  return extension.extend({
    addAttributes() {
      return { ...(this.parent?.() ?? {}), ...alignAttributes() };
    },
  }) as T;
}

/** 将当前光标所在列统一设置为指定对齐方式 */
export function setColumnAlign(editor: Editor, align: 'left' | 'center' | 'right' | null): boolean {
  const { state } = editor;
  const { $from } = state.selection;
  if ($from.depth < 2) return false;
  // 从光标向上找到列索引：单元格在行中的序号即列号。
  let cellDepth = -1;
  for (let d = $from.depth; d >= 1; d--) {
    const name = $from.node(d).type.name;
    if (name === 'tableCell' || name === 'tableHeader') { cellDepth = d; break; }
  }
  if (cellDepth < 0) return false;
  const column = $from.index(cellDepth - 1);
  let tablePos = -1;
  for (let d = cellDepth - 1; d >= 1; d--) {
    if ($from.node(d).type.name === 'table') { tablePos = $from.before(d); break; }
  }
  if (tablePos < 0) return false;
  const table = state.doc.nodeAt(tablePos);
  if (!table) return false;
  const tr = state.tr;
  let offset = tablePos + 1;
  table.forEach((row) => {
    let cellOffset = offset + 1;
    row.forEach((cell, index) => {
      if (index === column && cell.attrs.align !== align) {
        tr.setNodeMarkup(cellOffset, undefined, { ...cell.attrs, align });
      }
      cellOffset += cell.nodeSize;
    });
    offset += row.nodeSize;
  });
  if (!tr.docChanged) return false;
  editor.view.dispatch(tr);
  return true;
}
