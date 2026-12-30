import mermaid from 'mermaid';

const diagram = document.getElementById('diagram');
mermaid.initialize({
  startOnLoad: false,
  securityLevel: 'strict',
  htmlLabels: false,
  suppressErrorRendering: true,
  theme: 'dark',
  maxTextSize: 12000,
  maxEdges: 150
});

async function render() {
  try {
    const source = decodeURIComponent(location.hash.slice(1));
    if (!source.trim() || source.length > 12000) throw new Error('Invalid diagram length');
    const { svg } = await mermaid.render('mermaid-chart', source);
    diagram.innerHTML = svg;
    const image = diagram.querySelector('svg');
    const width = image?.viewBox.baseVal.width;
    if (width > 0) {
      image.style.width = Math.min(width, 1100) + 'px';
      image.style.maxWidth = 'none';
    }
  } catch {
    diagram.textContent = '图表无法绘制，可以在下方查看 Mermaid 源码。';
  }
}

render();
