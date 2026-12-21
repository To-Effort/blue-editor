import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/core';
import {
  editorJsonToMarkdown,
  markdownToCleanHtml,
  markdownToEditorHtml,
} from '../markdown';

type JsonDoc = JSONContent;

function fragment(html: string): DocumentFragment {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  return tpl.content;
}

describe('Typora 风格 ==高亮==', () => {
  it('解析为 mark 节点，并保留内部加粗格式', () => {
    const root = fragment(markdownToEditorHtml('这是 ==重点== 与 ==**加粗高亮**==。'));
    const marks = [...root.querySelectorAll('mark[data-type="highlight"]')];
    expect(marks).toHaveLength(2);
    expect(marks[0].textContent).toBe('重点');
    expect(marks[1].querySelector('strong')?.textContent).toBe('加粗高亮');
  });

  it('代码与行内公式里的高亮符号不误判', () => {
    const root = fragment(markdownToEditorHtml('`a == b` 与 $x == y$'));
    expect(root.querySelectorAll('mark')).toHaveLength(0);
  });

  it('ASCII 单词夹住的等号比较不当高亮，中文紧邻仍可高亮', () => {
    const root = fragment(markdownToEditorHtml('比较 a==b==c 的结果；这是==重点==的。'));
    const marks = [...root.querySelectorAll('mark')];
    expect(marks).toHaveLength(1);
    expect(marks[0].textContent).toBe('重点');
  });

  it('序列化回 Markdown 并再次解析保持一致', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: [
          { type: 'text', text: '普通 ' },
          { type: 'text', text: '高亮', marks: [{ type: 'highlight' }] },
          { type: 'text', text: ' 结尾' },
        ],
      }],
    };
    const md = editorJsonToMarkdown(doc);
    expect(md).toBe('普通 ==高亮== 结尾\n');
    const root = fragment(markdownToEditorHtml(md));
    expect(root.querySelector('mark')?.textContent).toBe('高亮');
  });

  it('字面双等号被转义，往返后不再变成高亮', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '比较 a == b' }] }],
    };
    const md = editorJsonToMarkdown(doc);
    expect(md).toContain('\\=');
    expect(fragment(markdownToEditorHtml(md)).querySelectorAll('mark')).toHaveLength(0);
  });

  it('行内代码与公式里的双等号在保存往返后不被转义破坏', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: [
          { type: 'text', text: 'a == b', marks: [{ type: 'code' }] },
        ],
      }],
    };
    const md = editorJsonToMarkdown(doc);
    const root = fragment(markdownToEditorHtml(md));
    expect(root.querySelector('code')?.textContent).toBe('a == b');
    expect(root.querySelector('mark')).toBeNull();
  });
});

describe('Typora 风格表格列对齐', () => {
  it('解析 :--- / :---: / ---: 为 style 属性', () => {
    const md = ['| 左 | 中 | 右 |', '| :--- | :---: | ---: |', '| a | b | c |'].join('\n');
    const root = fragment(markdownToEditorHtml(md));
    const cells = [...root.querySelectorAll('tbody td')];
    expect(cells.map(cell => cell.getAttribute('style'))).toEqual([
      'text-align:left', 'text-align:center', 'text-align:right',
    ]);
  });

  it('单元格 align 属性序列化回列对齐标记', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [{
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              { type: 'tableHeader', attrs: { align: 'left' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: '左' }] }] },
              { type: 'tableHeader', attrs: { align: 'center' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: '中' }] }] },
              { type: 'tableHeader', attrs: { align: 'right' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: '右' }] }] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', attrs: { align: 'left' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }] },
              { type: 'tableCell', attrs: { align: 'center' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'b' }] }] },
              { type: 'tableCell', attrs: { align: 'right' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'c' }] }] },
            ],
          },
        ],
      }],
    };
    const md = editorJsonToMarkdown(doc);
    expect(md).toContain('| :--- | :---: | ---: |');
    expect(fragment(markdownToEditorHtml(md)).querySelectorAll('tbody td')).toHaveLength(3);
  });

  it('无对齐信息的表格仍生成标准分隔行', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [{
        type: 'table',
        content: [{
          type: 'tableRow',
          content: [{ type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: '列' }] }] }],
        }],
      }],
    };
    expect(editorJsonToMarkdown(doc)).toContain('| --- |');
  });
});

describe('Typora 风格 [TOC] 目录', () => {
  it('解析为目录占位节点', () => {
    const root = fragment(markdownToEditorHtml('# 标题\n\n[TOC]\n\n正文'));
    expect(root.querySelector('div[data-type="toc"]')).not.toBeNull();
    expect(root.textContent).not.toContain('[TOC]');
  });

  it('序列化回 [TOC]', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: '标题' }] },
        { type: 'toc' },
      ],
    };
    expect(editorJsonToMarkdown(doc)).toContain('[TOC]');
  });

  it('纯净预览生成带锚点的目录', () => {
    const html = markdownToCleanHtml('# 第一章\n\n## 小节\n\n[TOC]');
    expect(html).toContain('class="blue-toc"');
    expect(html).toContain('href="#blue-h-1"');
    expect(html).toContain('href="#blue-h-2"');
    expect(html).toContain('id="blue-h-1"');
  });

  it('字面 [TOC] 文本在正文里被转义', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '[TOC]' }] }],
    };
    const md = editorJsonToMarkdown(doc);
    expect(md).toContain('\\[TOC]');
  });
});

describe('Typora 风格脚注', () => {
  it('引用与定义分别解析成节点', () => {
    const root = fragment(markdownToEditorHtml('正文[^note]。\n\n[^note]: 这是说明内容。'));
    const ref = root.querySelector('sup[data-type="footnote-ref"]');
    const def = root.querySelector('div[data-type="footnote-def"]');
    expect(ref?.getAttribute('data-label')).toBe('note');
    expect(ref?.textContent).toBe('1');
    expect(def?.getAttribute('data-label')).toBe('note');
  });

  it('未定义的引用保持普通文本', () => {
    const root = fragment(markdownToEditorHtml('正文[^missing]。'));
    expect(root.querySelector('sup[data-type="footnote-ref"]')).toBeNull();
    expect(root.textContent).toContain('[^missing]');
  });

  it('纯净预览渲染编号链接与文末脚注区', () => {
    const html = markdownToCleanHtml('正文[^1]。\n\n[^1]: 脚注内容');
    expect(html).toContain('class="blue-footnote-ref"');
    expect(html).toContain('href="#blue-fn-1"');
    expect(html).toContain('class="blue-footnotes"');
    expect(html).toContain('脚注内容');
  });

  it('返回链接与首个引用锚点严格匹配', () => {
    const root = fragment(markdownToCleanHtml('正文[^1]。\n\n[^1]: 脚注内容'));
    const back = root.querySelector('.blue-footnote-back') as HTMLAnchorElement | null;
    const ref = root.querySelector('.blue-footnote-ref a') as HTMLAnchorElement | null;
    expect(back?.getAttribute('href')).toBe(`#${ref?.id}`);
    expect(ref?.id).toBe('blue-fnref-1');
  });

  it('脚注内容里的原始 HTML 被转义，不产生可执行标签', () => {
    const root = fragment(markdownToCleanHtml('正文[^x]。\n\n[^x]: <script>alert(1)</script><img src=x onerror=alert(1)>'));
    expect(root.querySelector('script')).toBeNull();
    expect(root.querySelector('img[onerror]')).toBeNull();
    expect(root.textContent).toContain('<script>alert(1)</script>');
  });

  it('脚注节点序列化回 Typora 语法', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: '正文' },
            { type: 'footnoteRef', attrs: { label: '1', index: 1 } },
          ],
        },
        { type: 'footnoteDef', attrs: { label: '1', index: 1, text: '脚注内容' } },
      ],
    };
    const md = editorJsonToMarkdown(doc);
    expect(md).toContain('正文[^1]');
    expect(md).toContain('[^1]: 脚注内容');
  });
});

describe('Typora 风格 YAML front matter', () => {
  it('仅识别文档开头的元数据块', () => {
    const root = fragment(markdownToEditorHtml('---\ntitle: 测试\n---\n\n# 标题'));
    const fm = root.querySelector('div[data-type="front-matter"]');
    expect(fm).not.toBeNull();
    expect(root.querySelector('h1')?.textContent).toBe('标题');
  });

  it('正文中间的 --- 仍是分隔线，不误判为元数据', () => {
    const root = fragment(markdownToEditorHtml('正文\n\n---\n\n结尾'));
    expect(root.querySelector('div[data-type="front-matter"]')).toBeNull();
    expect(root.querySelector('hr')).not.toBeNull();
  });

  it('文档以 HR 开头且后文另有 HR 时不吞掉正文（丢稿回归）', () => {
    const root = fragment(markdownToEditorHtml('---\n\n正文段落\n\n---\n'));
    expect(root.querySelector('div[data-type="front-matter"]')).toBeNull();
    expect(root.querySelectorAll('hr')).toHaveLength(2);
    expect(root.textContent).toContain('正文段落');
  });

  it('元数据块只含注释/空行时不吞正文', () => {
    const root = fragment(markdownToEditorHtml('---\n\n# 正文标题\n\n---\n'));
    expect(root.querySelector('div[data-type="front-matter"]')).toBeNull();
    expect(root.querySelector('h1')?.textContent).toBe('正文标题');
  });

  it('纯净预览隐藏元数据', () => {
    const html = markdownToCleanHtml('---\ntitle: 测试\n---\n\n# 标题');
    expect(html).not.toContain('front-matter');
    expect(html).not.toContain('title: 测试');
    expect(html).toContain('标题');
  });

  it('序列化回 YAML front matter', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [
        { type: 'frontMatter', attrs: { raw: 'title: 测试\ntags:\n  - 随笔' } },
        { type: 'paragraph', content: [{ type: 'text', text: '正文' }] },
      ],
    };
    const md = editorJsonToMarkdown(doc);
    expect(md.startsWith('---\ntitle: 测试\ntags:\n  - 随笔\n---\n')).toBe(true);
    expect(fragment(markdownToEditorHtml(md)).querySelector('div[data-type="front-matter"]')).not.toBeNull();
  });
});

describe('Typora 式有序/无序列表解析与往返', () => {
  it('无序列表的三种标记都解析为 ul', () => {
    for (const marker of ['-', '*', '+']) {
      const root = fragment(markdownToEditorHtml(`${marker} 第一项\n${marker} 第二项`));
      expect(root.querySelector('ul')).not.toBeNull();
      expect([...root.querySelectorAll('li')].map(li => li.textContent)).toEqual(['第一项', '第二项']);
    }
  });

  it('有序列表保留非 1 起始值与自定义编号', () => {
    const root = fragment(markdownToEditorHtml('3. 第三项\n4. 第四项'));
    const ol = root.querySelector('ol');
    expect(ol?.getAttribute('start')).toBe('3');
    expect([...root.querySelectorAll('li')].map(li => li.textContent)).toEqual(['第三项', '第四项']);
  });

  it('列表 Markdown 经编辑器 HTML 往返后标记与编号不丢失', () => {
    const md = '- 苹果\n  - 红富士\n1. 第一\n2. 第二\n';
    const html = markdownToEditorHtml(md);
    const root = fragment(html);
    expect(root.querySelector('ul li ul li')?.textContent).toBe('红富士');
    expect([...root.querySelectorAll('ol > li')]).toHaveLength(2);
  });
});

describe('Typora 扩展语法：^上标^、~下标~、++下划线++', () => {
  it('三类标记解析为对应标签并保留内部加粗', () => {
    const root = fragment(markdownToEditorHtml('水分子 H~2~O，能量 E=mc^2^，重点 ++文字++ 与 ^**粗体**^。'));
    expect(root.querySelector('sub[data-type="subscript"]')?.textContent).toBe('2');
    expect(root.querySelector('sup[data-type="superscript"]')?.textContent).toBe('2');
    expect(root.querySelector('u[data-type="underline"]')?.textContent).toBe('文字');
    expect(root.querySelector('sup[data-type="superscript"] strong')?.textContent).toBe('粗体');
  });

  it('删除线 ~~ 不被误判为下标，脚注 [^1] 不被误判为上标', () => {
    const root = fragment(markdownToEditorHtml('~~删除~~ 与脚注[^1]。\n\n[^1]: 说明'));
    expect(root.querySelectorAll('sub[data-type="subscript"]')).toHaveLength(0);
    expect(root.querySelector('s')?.textContent ?? root.querySelector('del')?.textContent).toBe('删除');
    expect(root.querySelector('sup[data-type="footnote-ref"]')?.textContent).toBe('1');
    expect(root.querySelectorAll('sup[data-type="superscript"]')).toHaveLength(0);
  });

  it('三类语法序列化回 Markdown 并再次解析保持一致', () => {
    const doc: JsonDoc = {
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: [
          { type: 'text', text: 'H' },
          { type: 'text', text: '2', marks: [{ type: 'subscript' }] },
          { type: 'text', text: 'O 的 ' },
          { type: 'text', text: '2', marks: [{ type: 'superscript' }] },
          { type: 'text', text: ' 次方与 ' },
          { type: 'text', text: '重点', marks: [{ type: 'underline' }] },
        ],
      }],
    };
    const md = editorJsonToMarkdown(doc);
    expect(md).toBe('H~2~O 的 ^2^ 次方与 ++重点++\n');
    const root = fragment(markdownToEditorHtml(md));
    expect(root.querySelector('sub')?.textContent).toBe('2');
    expect(root.querySelector('sup')?.textContent).toBe('2');
    expect(root.querySelector('u')?.textContent).toBe('重点');
  });

  it('正文里的裸定界符在对应标记存在时被转义，往返后不误判', () => {
    const doc: JsonDoc = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [
        { type: 'text', text: '价格 ~ 和 a ^ b 与 c ++ d，另有 ' },
        { type: 'text', text: '真下标', marks: [{ type: 'subscript' }] },
        { type: 'text', text: '、' },
        { type: 'text', text: '真上标', marks: [{ type: 'superscript' }] },
        { type: 'text', text: '、' },
        { type: 'text', text: '真下划线', marks: [{ type: 'underline' }] },
      ] }],
    };
    const md = editorJsonToMarkdown(doc);
    expect(md).toContain('\\~');
    expect(md).toContain('\\^');
    expect(md).toContain('\\++');
    const root = fragment(markdownToEditorHtml(md));
    expect(root.querySelector('sub')?.textContent).toBe('真下标');
    expect(root.querySelector('sup')?.textContent).toBe('真上标');
    expect(root.querySelector('u')?.textContent).toBe('真下划线');
  });

  it('没有对应标记时正文里的单波浪线和加号不被转义', () => {
    const doc: JsonDoc = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '约 ~5 个 + 号，a ^ b' }] }],
    };
    const md = editorJsonToMarkdown(doc);
    expect(md).not.toContain('\\~');
    expect(md).not.toContain('\\^');
    expect(md).not.toContain('\\++');
  });

  it('公式里的 \\ce 化学方程式经 mhchem 渲染，且源码往返无损', () => {
    const md = '反应 $\\ce{H2O + CO2 -> H2CO3}$ 完成。';
    const clean = markdownToCleanHtml(md, { renderMath: true });
    expect(clean).toContain('katex');
    // 编辑器 HTML 里公式以 data-latex 原样保留，往返不丢源码
    const root = fragment(markdownToEditorHtml(md));
    expect(root.querySelector('[data-latex]')?.getAttribute('data-latex')).toBe('\\ce{H2O + CO2 -> H2CO3}');
  });
});

describe('定义列表、裸链接、图片属性与段落对齐', () => {
  it('定义列表解析成 dl/dt/dd，多个术语与定义都能识别', () => {
    const root = fragment(markdownToEditorHtml('术语A\n: 定义A1\n: 定义A2\n术语B\n: 定义B'));
    const dl = root.querySelector('dl');
    expect(dl).not.toBeNull();
    expect([...dl!.querySelectorAll('dt')].map(el => el.textContent)).toEqual(['术语A', '术语B']);
    expect([...dl!.querySelectorAll('dd')].map(el => el.textContent)).toEqual(['定义A1', '定义A2', '定义B']);
  });

  it('普通段落不会被误判为定义列表', () => {
    const root = fragment(markdownToEditorHtml('普通段落一\n普通段落二'));
    expect(root.querySelector('dl')).toBeNull();
  });

  it('裸 URL 自动链接带 data-autolink 标记，序列化还原成裸文本', () => {
    const md = '访问 https://example.com 结束';
    const root = fragment(markdownToEditorHtml(md));
    const a = root.querySelector('a[data-autolink="1"]');
    expect(a?.getAttribute('href')).toBe('https://example.com');
    const doc: JsonDoc = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [
        { type: 'text', text: '访问 ' },
        { type: 'text', text: 'https://example.com', marks: [{ type: 'link', attrs: { href: 'https://example.com', autolink: true } }] },
        { type: 'text', text: ' 结束' },
      ] }],
    };
    expect(editorJsonToMarkdown(doc).trim()).toBe(md);
    // 手动写的链接仍保留完整语法
    const manual: JsonDoc = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [
        { type: 'text', text: '链接', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] },
      ] }],
    };
    expect(editorJsonToMarkdown(manual).trim()).toBe('[链接](https://example.com)');
  });

  it('图片尺寸与居中解析成 img 属性，并序列化回 {width,align}', () => {
    const root = fragment(markdownToEditorHtml('![图](https://example.com/p.png){width=300,align=center}'));
    const img = root.querySelector('img');
    expect(img?.getAttribute('width')).toBe('300');
    expect(img?.getAttribute('data-align')).toBe('center');
    expect(editorJsonToMarkdown({
      type: 'doc',
      content: [{ type: 'image', attrs: { src: 'https://example.com/p.png', alt: '图', width: 300, align: 'center' } }],
    }).trim()).toBe('![图](https://example.com/p.png){width=300,align=center}');
  });

  it('段落与标题对齐解析成 data-align，并序列化回 {: align}', () => {
    const p = fragment(markdownToEditorHtml('居中段落\n{: center}')).querySelector('p');
    expect(p?.getAttribute('data-align')).toBe('center');
    const h = fragment(markdownToEditorHtml('# 标题\n{: right}')).querySelector('h1');
    expect(h?.getAttribute('data-align')).toBe('right');
    expect(editorJsonToMarkdown({
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { align: 'center' }, content: [{ type: 'text', text: '居中段落' }] }],
    }).trim()).toBe('居中段落\n{: center}');
  });

  it('预览路径同样识别对齐标记', () => {
    const clean = markdownToCleanHtml('居中段落\n{: center}', { renderMath: true });
    expect(clean).toContain('data-align="center"');
    expect(clean).toContain('text-align: center');
  });
});
