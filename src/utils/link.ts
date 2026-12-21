/** 链接地址的统一归一化与安全校验（右键插入、气泡条编辑、编辑器粘贴共用） */

/** 输入 `example.com` 补 https；文档相对路径、锚点等保持原样。 */
export function normalizeLinkHref(raw: string): string {
  // 先看首段，避免把目录中的文件名当成域名。
  const host = raw.split(/[/?#]/, 1)[0];
  if (/\.(?:md|markdown|mdown|txt|html?|pdf|docx?)$/i.test(host)) return raw;
  const domain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::\d{1,5})?$/i;
  return domain.test(host) ? `https://${raw}` : raw;
}

/**
 * 与 TipTap Link 扩展保持同一套 URI 规则。
 * defaultValidate 由 TipTap 注入；独立调用时只放行常见安全协议。
 */
export function isAllowedLinkUri(
  url: string,
  defaultValidate: (value: string) => boolean = (value) => /^(?:https?:|mailto:|tel:|ftp:)/i.test(value)
): boolean {
  if (!url || /[\x00-\x1f\x7f-\x9f]/.test(url)) return false;
  const compact = url.replace(/[\s\u180e\u2000-\u2029]/g, '');
  if (url.startsWith('//')) {
    if (!/^\/\/[^/?#\\\s]/.test(url) || url.includes('\\')) return false;
    try { return !!new URL(`https:${url}`).hostname; }
    catch { return false; }
  }
  // 只有首段不含冒号的相对地址可以跳过协议校验。
  if (/^[^/?#]*:/.test(compact)) return defaultValidate(compact);
  return !!compact && !/^[\\/]{2}/.test(compact);
}
