// Typora 语法在真实 TipTap 编辑器层的验证：节点视图、列对齐命令、斜杠菜单插入。
import { readFileSync } from 'node:fs';
import { TextSelection } from '@tiptap/pm/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../../services/bridge';
import { createBlueEditor } from '../createEditor';
import { SlashMenuController } from '../slash';
import { setColumnAlign } from '../typoraExtensions';

const hosts: ReturnType<typeof createBlueEditor>[] = [];
const cleanup: (() => void)[] = [];

afterEach(() => {
  hosts.splice(0).forEach(host => host.destroy());
  cleanup.splice(0).reverse().forEach(fn => fn());
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(markdown: string) {
  const el = () => document.createElement('div');
  const menu = el(), tableBar = el(), bubbleBar = el();
  const host = createBlueEditor({
    element: el(), scrollContainer: el(), slashMenuEl: menu, tableBarEl: tableBar, bubbleBarEl: bubbleBar,
    getDocPath: () => null, isTypewriter: () => false, isFocusMode: () => false,
    onChange: vi.fn(), onSelectionChange: vi.fn(), onOpenCard: vi.fn(), onOpenLink: vi.fn(), onToast: vi.fn(),
  });
  hosts.push(host);
  host.setMarkdown(markdown);
  const { editor } = host;
  vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue({ left: 0, right: 0, top: 0, bottom: 0 });
  editor.view.setProps({ handleScrollToSelection: () => true });
  return { host, editor, menu, tableBar, bubbleBar };
}

function hasNode(editor: ReturnType<typeof createBlueEditor>['editor'], name: string): boolean {
  let found = false;
  editor.state.doc.descendants(node => { if (node.type.name === name) found = true; });
  return found;
}

describe('Typora 节点在编辑器中正确挂载', () => {
  it('高亮、目录、脚注、YAML 节点都能从 Markdown 载入并往返无损', () => {
    const md = [
      '---', 'title: 测试', '---', '',
      '# 标题', '', '[TOC]', '',
      '正文 ==重点== 和脚注[^1]。', '', '[^1]: 脚注内容',
    ].join('\n');
    const { host, editor } = setup(md);
    expect(hasNode(editor, 'frontMatter')).toBe(true);
    expect(hasNode(editor, 'heading')).toBe(true);
    expect(hasNode(editor, 'toc')).toBe(true);
    expect(hasNode(editor, 'footnoteDef')).toBe(true);
    let refFound = false;
    editor.state.doc.descendants(node => {
      if (node.type.name === 'footnoteRef') refFound = true;
    });
    expect(refFound).toBe(true);
    const saved = host.getMarkdown();
    expect(saved).toContain('==重点==');
    expect(saved).toContain('[^1]: 脚注内容');
    expect(saved).toContain('[TOC]');
    expect(saved).toContain('title: 测试');
    // 二次载入保持一致
    host.setMarkdown(saved);
    expect(host.getMarkdown()).toBe(saved);
  });

  it('目录节点视图按标题渲染条目', () => {
    const { editor } = setup('# 第一章\n\n## 小节\n\n[TOC]');
    const block = editor.view.dom.querySelector('.toc-block');
    expect(block).not.toBeNull();
    const buttons = [...block!.querySelectorAll('button')];
    expect(buttons.map(b => b.textContent)).toEqual(['第一章', '小节']);
  });

  it('脚注定义节点视图显示标签与内容', () => {
    const { editor } = setup('正文[^note]。\n\n[^note]: 说明内容');
    const def = editor.view.dom.querySelector('.footnote-def');
    expect(def?.querySelector('.footnote-def-badge')?.textContent).toBe('[^note]:');
    expect(def?.querySelector('.footnote-def-text')?.textContent).toBe('说明内容');
  });

  it('YAML 元数据节点视图可编辑并实时写回文档', () => {
    const { editor } = setup('---\ntitle: 原值\n---\n\n正文');
    const block = editor.view.dom.querySelector('.front-matter-block') as HTMLElement;
    expect(block).not.toBeNull();
    block.querySelector<HTMLButtonElement>('.front-matter-edit')!.click();
    const textarea = block.querySelector<HTMLTextAreaElement>('.front-matter-input')!;
    expect(textarea.classList.contains('hidden')).toBe(false);
    textarea.value = 'title: 新值';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    let raw = '';
    editor.state.doc.descendants(node => { if (node.type.name === 'frontMatter') raw = String(node.attrs.raw); });
    expect(raw).toBe('title: 新值');
  });
});

describe('Typora 表格列对齐命令', () => {
  it('整列统一设置对齐，并反映到序列化的分隔行', () => {
    const { host, editor } = setup('| 左 | 中 | 右 |\n| --- | --- | --- |\n| a | b | c |');
    // 光标落到第一列的表头单元格
    let cellPos = -1;
    editor.state.doc.descendants((node, pos) => {
      if (cellPos < 0 && node.type.name === 'tableHeader') cellPos = pos + 2;
    });
    expect(cellPos).toBeGreaterThan(0);
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, cellPos)));
    expect(setColumnAlign(editor, 'center')).toBe(true);
    const md = host.getMarkdown();
    expect(md).toContain('| :---: | --- | --- |');
    // 整列（表头 + 数据行）都带对齐
    const aligns: (string | null)[] = [];
    editor.state.doc.descendants(node => {
      if (node.type.name === 'tableHeader' || node.type.name === 'tableCell') aligns.push(node.attrs.align ?? null);
    });
    expect(aligns).toEqual(['center', null, null, 'center', null, null]);
  });

  it('再次设置相同对齐时不产生空事务', () => {
    const { editor } = setup('| 列 |\n| --- |\n| a |');
    let cellPos = -1;
    editor.state.doc.descendants((node, pos) => {
      if (cellPos < 0 && node.type.name === 'tableHeader') cellPos = pos + 2;
    });
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, cellPos)));
    expect(setColumnAlign(editor, 'left')).toBe(true);
    expect(setColumnAlign(editor, 'left')).toBe(false);
  });
});

describe('Typora 斜杠菜单插入', () => {
  it.each([
    ['bulletList', '无序列表', 'bulletList'],
    ['orderedList', '有序列表', 'orderedList'],
    ['无序', '无序列表（中文检索）', 'bulletList'],
    ['youxu', '有序列表（拼音检索）', 'orderedList'],
    ['多选', '多选清单（中文检索）', 'taskList'],
    ['task', '多选清单（英文检索）', 'taskList'],
    ['toc', '目录 [TOC]', 'toc'],
    ['footnote', '脚注', 'footnoteDef'],
    ['frontmatter', 'YAML 元数据', 'frontMatter'],
  ])('斜杠命令 /%s 插入「%s」生成 %s 节点', (query, _title, nodeName) => {
    const { editor } = setup('正文');
    const menuEl = document.createElement('div');
    const menu = new SlashMenuController(menuEl, editor);
    const end = editor.state.doc.content.size - 1;
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, end)));
    editor.commands.insertContent(` /${query}`);
    menu.update();
    const item = menuEl.querySelector<HTMLElement>('.slash-item');
    expect(item, `未找到 /${query} 命令`).not.toBeNull();
    item!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(hasNode(editor, nodeName)).toBe(true);
  });

  it('文档已有 YAML 元数据时重复插入不会生成第二块', () => {
    const { editor } = setup('---\ntitle: 原值\n---\n\n正文');
    const menuEl = document.createElement('div');
    const menu = new SlashMenuController(menuEl, editor);
    const insert = () => {
      const end = editor.state.doc.content.size - 1;
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, end)));
      editor.commands.insertContent(' /frontmatter');
      menu.update();
      const item = menuEl.querySelector<HTMLElement>('.slash-item');
      item!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    };
    insert();
    insert();
    let count = 0;
    let raw = '';
    editor.state.doc.descendants(node => {
      if (node.type.name === 'frontMatter') { count++; raw = String(node.attrs.raw); }
    });
    expect(count).toBe(1);
    expect(raw).toBe('title: 原值');
  });
});

describe('Typora 扩展语法 Mark 在编辑器层', () => {
  function hasMark(editor: ReturnType<typeof createBlueEditor>['editor'], name: string): boolean {
    let found = false;
    editor.state.doc.descendants(node => {
      if (node.type.name === 'text' && node.marks.some(m => m.type.name === name)) found = true;
    });
    return found;
  }

  it('上标/下标/下划线从 Markdown 载入后成为对应 mark', () => {
    const { editor } = setup('水 H~2~O，能量 E=mc^2^，重点 ++文字++。');
    expect(hasMark(editor, 'subscript')).toBe(true);
    expect(hasMark(editor, 'superscript')).toBe(true);
    expect(hasMark(editor, 'underline')).toBe(true);
  });

  it('toggleMark 命令可为选中文字切换三类 mark', () => {
    const { editor } = setup('示例文字');
    editor.commands.setTextSelection({ from: 1, to: 5 });
    for (const name of ['superscript', 'subscript', 'underline']) {
      editor.commands.toggleMark(name);
      expect(editor.isActive(name)).toBe(true);
      editor.commands.toggleMark(name);
      expect(editor.isActive(name)).toBe(false);
    }
  });

  it('三类 mark 经编辑器往返 Markdown 后不丢失', () => {
    const { host, editor } = setup('H~2~O 的 ^2^ 次方与 ++重点++。');
    expect(hasMark(editor, 'subscript')).toBe(true);
    expect(hasMark(editor, 'superscript')).toBe(true);
    expect(hasMark(editor, 'underline')).toBe(true);
    const saved = host.getMarkdown();
    expect(saved).toContain('~2~');
    expect(saved).toContain('^2^');
    expect(saved).toContain('++重点++');
    const { editor: reloaded } = setup(saved);
    expect(hasMark(reloaded, 'subscript')).toBe(true);
    expect(hasMark(reloaded, 'superscript')).toBe(true);
    expect(hasMark(reloaded, 'underline')).toBe(true);
  });

  it('脚注 <sup> 不被上标 mark 吞掉', () => {
    const { editor } = setup('脚注[^1]。\n\n[^1]: 说明');
    expect(hasMark(editor, 'superscript')).toBe(false);
    let footnoteRef = false;
    editor.state.doc.descendants(node => { if (node.type.name === 'footnoteRef') footnoteRef = true; });
    expect(footnoteRef).toBe(true);
  });
});
