import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { createBlueEditor } from '../../editor/createEditor';
import type { AppSettings } from '../../services/bridge';
import { $ } from '../dom';

const page = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
const cleanup: (() => void)[] = [];

beforeEach(() => {
  document.body.replaceChildren(...page.body.cloneNode(true).childNodes);
  document.querySelectorAll('dialog').forEach(dlg => {
    dlg.showModal = () => { dlg.open = true; };
    dlg.close = () => { dlg.open = false; dlg.dispatchEvent(new Event('close')); };
  });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} takeRecords() { return []; } });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  for (const target of [window as EventTarget, document as EventTarget]) {
    const add = target.addEventListener.bind(target);
    vi.spyOn(target, 'addEventListener').mockImplementation((type, listener, options) => {
      cleanup.push(() => target.removeEventListener(type, listener, options));
      add(type, listener, options);
    });
  }
});

afterEach(() => {
  cleanup.splice(0).reverse().forEach(fn => fn());
  document.body.replaceChildren();
  document.body.className = '';
  delete document.documentElement.dataset.skin;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function boot(settings: AppSettings = {}) {
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal('matchMedia', () => media);
  const runtime = await import('../../services/bridge');
  const { bridge } = runtime;
  vi.spyOn(bridge, 'settingsGet').mockResolvedValue({ autoSave: false, autoCheckUpdate: false, ...settings });
  vi.spyOn(bridge, 'settingsSet').mockResolvedValue(undefined);
  vi.spyOn(bridge, 'consumeStartupFiles').mockResolvedValue([]);
  vi.spyOn(bridge, 'draftList').mockResolvedValue([]);
  vi.spyOn(bridge, 'draftSave').mockResolvedValue(undefined);
  vi.spyOn(bridge, 'draftClear').mockResolvedValue(undefined);
  vi.spyOn(bridge, 'themesList').mockResolvedValue([]);
  const win = window as unknown as { __blueV1?: { editor: ReturnType<typeof createBlueEditor> } };
  delete win.__blueV1;
  await import('../../main');
  await vi.waitFor(() => expect(win.__blueV1).toBeTruthy());
  const handle = win.__blueV1!.editor;
  vi.spyOn(handle.editor.view, 'coordsAtPos').mockReturnValue({ left: 0, right: 0, top: 0, bottom: 0 });
  // jsdom 的 Range 没有 getBoundingClientRect，选中文字时气泡工具条定位会用到。
  const selection = window.getSelection();
  if (selection) {
    vi.spyOn(selection, 'getRangeAt').mockReturnValue({
      getBoundingClientRect: () => ({ width: 0, height: 0, top: 0, bottom: 0, left: 0, right: 0 }),
    } as Range);
  }
  cleanup.push(() => handle.destroy());
  vi.useFakeTimers();
  return handle;
}

const css = readFileSync('src/styles/app.css', 'utf8');

describe('编辑区右键快捷菜单', () => {
  it('启动时渲染图标，并把当前字号同步到数值按钮', async () => {
    await boot({ editorFontSize: 20 });
    for (const id of ['quick-bullet-list', 'quick-ordered-list', 'quick-task-list', 'quick-link', 'quick-table', 'quick-math', 'quick-code']) {
      expect($(id).querySelector('.quick-ico')?.innerHTML).toContain('<svg');
    }
    expect($('quick-font-reset').textContent).toBe('20');
    expect(document.documentElement.style.getPropertyValue('--editor-font-size')).toBe('20px');
  });

  it('字号增减与重置同步数值、CSS 变量和设置弹窗', async () => {
    const handle = await boot({ editorFontSize: 20 });
    const bridge = (await import('../../services/bridge')).bridge;
    $('quick-font-inc').click();
    expect($('quick-font-reset').textContent).toBe('21');
    expect(document.documentElement.style.getPropertyValue('--editor-font-size')).toBe('21px');
    expect($('pop-font-val').textContent).toBe('21');
    expect($<HTMLInputElement>('set-font-size').value).toBe('21');

    $('quick-font-dec').click();
    expect($('quick-font-reset').textContent).toBe('20');

    $('quick-font-reset').click();
    expect($('quick-font-reset').textContent).toBe('15.5');
    expect(document.documentElement.style.getPropertyValue('--editor-font-size')).toBe('15.5px');
    // 重置恢复默认会触发一次持久化保存。
    await vi.advanceTimersByTimeAsync(350);
    expect(bridge.settingsSet).toHaveBeenCalledWith({ editorFontSize: 15.5 });
    expect(handle).toBeTruthy();
  });

  it.each([
    [11, 'quick-font-dec', 'quick-font-inc'],
    [32, 'quick-font-inc', 'quick-font-dec'],
  ])('字号到边界 %i 时禁用对应按钮', async (size, disabledId, enabledId) => {
    await boot({ editorFontSize: size });
    expect($<HTMLButtonElement>(disabledId).disabled).toBe(true);
    expect($<HTMLButtonElement>(enabledId).disabled).toBe(false);
  });

  const openMenu = (x = 200, y = 150) => {
    $('panes').dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, clientX: x, clientY: y,
    }));
  };

  it('菜单默认隐藏，编辑区右键时在鼠标处弹出并阻止原生菜单', async () => {
    await boot();
    const menu = $('quick-context-menu');
    expect(menu.classList.contains('hidden')).toBe(true);
    const event = new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, clientX: 200, clientY: 150,
    });
    $('panes').dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(menu.classList.contains('hidden')).toBe(false);
    expect(menu.style.left).toBe('200px');
    expect(menu.style.top).toBe('150px');
  });

  it('菜单贴近边缘时自动收进视口内', async () => {
    await boot();
    openMenu(window.innerWidth - 2, window.innerHeight - 2);
    const menu = $('quick-context-menu');
    expect(parseFloat(menu.style.left)).toBeLessThanOrEqual(window.innerWidth - 8);
    expect(parseFloat(menu.style.top)).toBeLessThanOrEqual(window.innerHeight - 8);
    expect(parseFloat(menu.style.left)).toBeGreaterThanOrEqual(8);
    expect(parseFloat(menu.style.top)).toBeGreaterThanOrEqual(8);
  });

  it('Esc 与点击菜单外都能关闭菜单', async () => {
    await boot();
    const menu = $('quick-context-menu');
    openMenu();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(menu.classList.contains('hidden')).toBe(true);
    openMenu();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(menu.classList.contains('hidden')).toBe(true);
  });

  it('菜单内点击字号按钮不关闭菜单，可连续调节', async () => {
    await boot({ editorFontSize: 20 });
    openMenu();
    $('quick-font-inc').click();
    expect($('quick-font-reset').textContent).toBe('21');
    expect($('quick-context-menu').classList.contains('hidden')).toBe(false);
    $('quick-font-reset').click();
    expect($('quick-font-reset').textContent).toBe('15.5');
    expect($('quick-context-menu').classList.contains('hidden')).toBe(false);
  });

  const hasNode = (ed: ReturnType<typeof createBlueEditor>['editor'], name: string) => {
    let found = false;
    ed.state.doc.descendants(node => { if (node.type.name === name) found = true; });
    return found;
  };

  it.each([
    ['quick-bullet-list', 'bulletList'],
    ['quick-ordered-list', 'orderedList'],
    ['quick-task-list', 'taskList'],
    ['quick-table', 'table'],
    ['quick-math', 'mathBlock'],
    ['quick-code', 'codeBlock'],
  ])('%s 菜单项复用编辑器命令插入 %s 节点并收起菜单', async (buttonId, nodeName) => {
    const handle = await boot();
    const ed = handle.editor;
    ed.commands.setContent('<p>正文</p>');
    openMenu();
    $(buttonId).click();
    expect(hasNode(ed, nodeName)).toBe(true);
    expect($('quick-context-menu').classList.contains('hidden')).toBe(true);
  });

  it('右键菜单按当前列表类型标记激活项，切换时不改动原文其它内容', async () => {
    const handle = await boot();
    const ed = handle.editor;
    ed.commands.setContent('<ol start="3"><li><p>第三</p></li><li><p>第四</p></li></ol>');
    openMenu();
    expect($('quick-ordered-list').dataset.active).toBe('true');
    expect($('quick-bullet-list').dataset.active).toBe('false');
    $('quick-bullet-list').click();
    expect(hasNode(ed, 'bulletList')).toBe(true);
    expect(ed.getHTML()).toContain('第三');
    expect(ed.getHTML()).toContain('第四');
    openMenu();
    expect($('quick-bullet-list').dataset.active).toBe('true');
    $('quick-ordered-list').click();
    expect(hasNode(ed, 'orderedList')).toBe(true);
    expect(ed.getHTML()).toContain('第三');
  });

  const linkMarks = (ed: ReturnType<typeof createBlueEditor>['editor']) => {
    const found: { text: string; href: string; marks: string[] }[] = [];
    ed.state.doc.descendants(node => {
      if (!node.isText) return;
      const link = node.marks.find(m => m.type.name === 'link');
      if (link) found.push({ text: node.text || '', href: String(link.attrs.href), marks: node.marks.map(m => m.type.name) });
    });
    return found;
  };

  it('右键插入链接：填写文字与网址后生成链接并收起菜单', async () => {
    const handle = await boot();
    const ed = handle.editor;
    ed.commands.setContent('<p>正文</p>');
    ed.chain().focus('end').run();
    openMenu();
    $('quick-link').click();
    expect($('quick-context-menu').classList.contains('hidden')).toBe(true);
    expect($('quick-link-popover').classList.contains('hidden')).toBe(false);
    $<HTMLInputElement>('quick-link-label').value = '帮助文档';
    $<HTMLInputElement>('quick-link-href').value = 'example.com/docs';
    $('quick-link-ok').click();
    expect(linkMarks(ed)).toEqual([{ text: '帮助文档', href: 'https://example.com/docs', marks: ['link'] }]);
    expect($('quick-link-popover').classList.contains('hidden')).toBe(true);
    expect($('quick-link-error').classList.contains('hidden')).toBe(true);
  });

  it('有选区时插入链接默认保留原文字与格式，只补链接', async () => {
    const handle = await boot();
    const ed = handle.editor;
    ed.commands.setContent('<p><strong>重点</strong>内容</p>');
    ed.chain().setTextSelection({ from: 1, to: 3 }).run();
    openMenu();
    $('quick-link').click();
    expect($<HTMLInputElement>('quick-link-label').value).toBe('重点');
    $<HTMLInputElement>('quick-link-href').value = 'docs/guide.md';
    $('quick-link-ok').click();
    const links = linkMarks(ed);
    expect(links).toHaveLength(1);
    expect(links[0].text).toBe('重点');
    expect(links[0].href).toBe('docs/guide.md');
    expect(links[0].marks).toEqual(expect.arrayContaining(['bold', 'link']));
  });

  it('危险链接地址不会写入文档，只在浮层内报错', async () => {
    const handle = await boot();
    const ed = handle.editor;
    ed.commands.setContent('<p>正文</p>');
    openMenu();
    $('quick-link').click();
    $<HTMLInputElement>('quick-link-href').value = 'javascript:alert(1)';
    $('quick-link-ok').click();
    expect($('quick-link-error').classList.contains('hidden')).toBe(false);
    expect($('quick-link-error').textContent).toContain('不可用');
    expect(linkMarks(ed)).toEqual([]);
    expect(ed.getHTML()).toContain('正文');
    expect($('quick-link-popover').classList.contains('hidden')).toBe(false);
  });

  it('Esc 关闭链接浮层，点击外部也会关闭浮层', async () => {
    await boot();
    openMenu();
    $('quick-link').click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect($('quick-link-popover').classList.contains('hidden')).toBe(true);
    openMenu();
    $('quick-link').click();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect($('quick-link-popover').classList.contains('hidden')).toBe(true);
  });

  it('切换源码模式时收起菜单，右键时插入项置灰且不改动文档', async () => {
    const handle = await boot();
    const ed = handle.editor;
    ed.commands.setContent('<p>正文</p>');
    openMenu();
    expect($('quick-context-menu').classList.contains('hidden')).toBe(false);
    $('btn-source').click();
    expect($('quick-context-menu').classList.contains('hidden')).toBe(true);

    const before = ed.getHTML();
    openMenu();
    for (const id of ['quick-task-list', 'quick-link', 'quick-table', 'quick-math', 'quick-code']) {
      expect($<HTMLButtonElement>(id).disabled).toBe(true);
      $(id).click();
    }
    expect(ed.getHTML()).toBe(before);
  });

  it('回到富文本后插入项恢复可用', async () => {
    await boot();
    $('btn-source').click();
    openMenu();
    expect($<HTMLButtonElement>('quick-table').disabled).toBe(true);
    $('btn-source').click();
    openMenu();
    expect($<HTMLButtonElement>('quick-table').disabled).toBe(false);
  });

  it('源码模式下点击「插入链接」不会打开浮层', async () => {
    await boot();
    $('btn-source').click();
    openMenu();
    const btn = $<HTMLButtonElement>('quick-link');
    expect(btn.disabled).toBe(true);
    btn.click();
    expect($('quick-link-popover').classList.contains('hidden')).toBe(true);
  });

  it('光标在任务清单内时「多选列表」显示激活状态', async () => {
    const handle = await boot();
    handle.editor.commands.setContent('<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>待办</p></li></ul>');
    openMenu();
    expect($('quick-task-list').dataset.active).toBe('true');
    expect($('quick-ordered-list').dataset.active).toBe('false');
  });

  const subTrigger = (label: string) =>
    [...document.querySelectorAll<HTMLElement>('.quick-ctx-sub-trigger')]
      .find(el => el.textContent?.includes(label))!;
  const submenu = (label: string) => subTrigger(label).parentElement!.querySelector<HTMLElement>('.quick-ctx-submenu')!;

  it('悬停「段落」展开子菜单，选择三级标题后切换当前段落并收起菜单', async () => {
    const handle = await boot();
    handle.editor.commands.setContent('<p>正文</p>');
    openMenu();
    subTrigger('段落').dispatchEvent(new MouseEvent('mouseenter'));
    expect(submenu('段落').classList.contains('hidden')).toBe(false);
    expect(subTrigger('段落').getAttribute('aria-expanded')).toBe('true');
    submenu('段落').querySelector<HTMLElement>('[data-heading-level="3"]')!.click();
    expect(hasNode(handle.editor, 'heading')).toBe(true);
    expect(handle.editor.state.doc.firstChild?.attrs.level).toBe(3);
    expect($('quick-context-menu').classList.contains('hidden')).toBe(true);
  });

  it('「正文」把标题恢复为普通段落', async () => {
    const handle = await boot();
    handle.editor.commands.setContent('<h2>标题</h2>');
    openMenu();
    subTrigger('段落').dispatchEvent(new MouseEvent('mouseenter'));
    submenu('段落').querySelector<HTMLElement>('[data-heading-level="0"]')!.click();
    expect(handle.editor.state.doc.firstChild?.type.name).toBe('paragraph');
  });

  it('「文字字号」只改选中文字，不动整篇正文字号', async () => {
    const handle = await boot({ editorFontSize: 20 });
    const ed = handle.editor;
    ed.commands.setContent('<p>甲乙丙</p>');
    ed.chain().setTextSelection({ from: 2, to: 3 }).run();
    openMenu();
    subTrigger('文字字号').dispatchEvent(new MouseEvent('mouseenter'));
    expect(submenu('文字字号').classList.contains('hidden')).toBe(false);
    const btn = submenu('文字字号').querySelector<HTMLElement>('[data-font-size="24"]')!;
    expect(btn.getAttribute('data-active')).toBe('false');
    btn.click();
    expect($('quick-font-reset').textContent).toBe('20');
    expect(document.documentElement.style.getPropertyValue('--editor-font-size')).toBe('20px');
    expect($('quick-context-menu').classList.contains('hidden')).toBe(true);
    const marked: string[] = [];
    ed.state.doc.descendants(node => {
      if (node.isText && node.marks.some(m => m.type.name === 'localFontSize')) marked.push(node.text || '');
    });
    expect(marked).toEqual(['乙']);
  });

  it('从 Markdown 重载后局部字号仍然保留', async () => {
    const handle = await boot();
    handle.setMarkdown('甲{24}乙{/}丙');
    const sizes: string[] = [];
    handle.editor.state.doc.descendants(node => {
      if (!node.isText) return;
      for (const mark of node.marks) {
        if (mark.type.name === 'localFontSize') sizes.push(String(mark.attrs.size));
      }
    });
    expect(sizes).toEqual(['24']);
    expect(handle.editor.getHTML()).toContain('font-size: 24px');
  });

  it('「恢复默认」只清除选中文字的字号，不动全局字号', async () => {
    const handle = await boot({ editorFontSize: 20 });
    const ed = handle.editor;
    ed.commands.setContent('<p>甲乙丙</p>');
    ed.chain().setTextSelection({ from: 1, to: 2 }).setMark('localFontSize', { size: 24 }).run();
    openMenu();
    subTrigger('文字字号').dispatchEvent(new MouseEvent('mouseenter'));
    const reset = submenu('文字字号').querySelector<HTMLElement>('[data-font-size="default"]')!;
    expect(reset.getAttribute('data-active')).toBe('false');
    reset.click();
    expect($('quick-font-reset').textContent).toBe('20');
    expect(document.documentElement.style.getPropertyValue('--editor-font-size')).toBe('20px');
    const marked: string[] = [];
    ed.state.doc.descendants(node => {
      if (node.isText && node.marks.some(m => m.type.name === 'localFontSize')) marked.push(node.text || '');
    });
    expect(marked).toEqual([]);
  });

  it('Esc 先收起子菜单，再按才关闭整个菜单', async () => {
    await boot();
    openMenu();
    subTrigger('段落').dispatchEvent(new MouseEvent('mouseenter'));
    const esc = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    esc();
    expect(submenu('段落').classList.contains('hidden')).toBe(true);
    expect($('quick-context-menu').classList.contains('hidden')).toBe(false);
    esc();
    expect($('quick-context-menu').classList.contains('hidden')).toBe(true);
  });

  it('源码模式下段落和局部字号置灰，顶部正文字号仍可调节', async () => {
    const handle = await boot();
    $('btn-source').click();
    openMenu();
    subTrigger('段落').dispatchEvent(new MouseEvent('mouseenter'));
    const heading = submenu('段落').querySelector<HTMLButtonElement>('[data-heading-level="1"]')!;
    expect(heading.disabled).toBe(true);
    const before = handle.editor.getHTML();
    heading.click();
    expect(handle.editor.getHTML()).toBe(before);
    expect($('quick-context-menu').classList.contains('hidden')).toBe(false);
    subTrigger('文字字号').dispatchEvent(new MouseEvent('mouseenter'));
    const size = submenu('文字字号').querySelector<HTMLButtonElement>('[data-font-size="18"]')!;
    expect(size.disabled).toBe(true);
    size.click();
    expect(handle.editor.getHTML()).toBe(before);
    $('quick-font-inc').click();
    expect($('quick-font-reset').textContent).toBe('16.5');
  });

  it('专注模式淡出规则不再引用已移除的常驻工具条', () => {
    expect(css).toContain('body.focus-mode.is-typing :is(#topbar, #statusbar)');
    expect(css).not.toMatch(/\.quick-toolbar\s*\{/);
    expect(css).not.toContain('#quick-toolbar:not(.hidden)');
  });
});
