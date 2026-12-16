import { icon } from './icons.js';
import { state } from './app.js';
import { codeFiles } from 'radarline:sources';

export { codeFiles };
export const methodFiles = {
  plain: 'ground-vector.js',
  imm: 'imm-kalman.js',
  predict: 'neural-prediction.js',
  buffer: 'buffered-neural.js',
  hybrid: 'hybrid.js',
};
export function methodForFile(name) {
  return Object.keys(methodFiles).find((id) => methodFiles[id] === name);
}
const labels = {
  'index.js': 'Tracker registry',
  'engine.js': 'Polling, delay and scoring',
  'geo.js': 'Distance and direction',
  'rts.js': 'RTS smoother',
};
const escapeHTML = (raw) => raw.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

// Only trusted, locally bundled files are selectable. Escape every token before
// adding markup, including operators inside expressions and example strings.
function highlight(line) {
  const tokens =
    /(\/\/.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:export|import|function|return|let|const|from|if|else|switch|case|for|of|in|new|throw|break|default|continue|typeof|true|false|null|undefined)\b|\b\d+(?:\.\d+)?(?:e-?\d+)?\b)/g;
  return line
    .split(tokens)
    .map((part, i) => {
      if (i % 2 === 0) return escapeHTML(part);
      const kind = part.startsWith('//')
        ? 'comment'
        : /^['"]/.test(part)
          ? 'string'
          : /^\d/.test(part)
            ? 'number'
            : 'keyword';
      return `<span class="syntax-${kind}">${escapeHTML(part)}</span>`;
    })
    .join('');
}
export function sourceView(file) {
  const entry = (name) =>
    `<button class="${file === name ? 'chosen' : ''}" data-source="${name}">${icon('code', 15)}<span>${name}</span></button>`;
  const code = codeFiles[file].trimEnd().split('\n');
  const link = 'https://github.com/FlorentB974/radarline/blob/main/algorithms/' + file;
  return `<div class="pageTitle between"><h1>Algorithm source</h1>
 <button data-guide="${state.method}" class="outline">${icon('left', 16)}Method guide</button></div>
 <div class="docs files"><aside aria-label="Algorithm files"><h4>Trackers</h4>
 ${Object.values(methodFiles).map(entry).join('')}<h4>Shared modules</h4>
 ${Object.keys(labels).map(entry).join('')}</aside>
 <section class="panel file"><div class="ph"><div><span>algorithms/</span><strong>${file}</strong></div>
 <div class="file-actions"><button data-do="copycode" title="Copy source">${icon('copy', 15)}Copy</button>
 <button data-do="savecode" aria-label="Download source" title="Download source">${icon('download', 16)}</button>
 <a target="_blank" rel="noopener" href="${link}">GitHub ↗</a></div></div>
 <div class="fileinfo">${labels[file] || 'Tracker'} · JavaScript · ${code.length} lines</div>
 <pre tabindex="0" aria-label="${file}"><code>${code.map((l) => `<span class="sourceline">${highlight(l)}</span>`).join('\n')}</code></pre></section></div>`;
}
export async function copySource(button, file) {
  try {
    await navigator.clipboard.writeText(codeFiles[file]);
    button.textContent = 'Copied';
  } catch {
    const selection = window.getSelection();
    selection.selectAllChildren(document.querySelector('.file code'));
    button.textContent = 'Selected';
  }
  setTimeout(() => {
    button.innerHTML = icon('copy', 15) + 'Copy';
  }, 1800);
}
export function saveSource(file) {
  const link = document.createElement('a');
  link.download = file;
  link.href = URL.createObjectURL(new Blob([codeFiles[file]], { type: 'text/plain;charset=utf-8' }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}
