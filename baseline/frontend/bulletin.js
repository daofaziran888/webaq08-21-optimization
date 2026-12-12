const allowed = new Set(['P', 'EM', 'STRONG', 'BR']);
function copyContent(node) {
  if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.data);
  const result = allowed.has(node.nodeName) ? document.createElement(node.nodeName.toLowerCase()) : document.createDocumentFragment();
  for (const child of node.childNodes) result.append(copyContent(child));
  return result;
}
export function renderBulletin(article, text) {
  const input = document.createElement('template');
  input.innerHTML = text;
  article.replaceChildren(copyContent(input.content));
}
