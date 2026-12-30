import path from 'node:path';

export async function buildMermaidView(root) {
  const { build } = await import('esbuild');
  return build({
    entryPoints: [path.join(root, 'src', 'mermaid-view.mjs')],
    bundle: true,
    platform: 'browser',
    target: 'es2022',
    format: 'iife',
    write: false,
    minify: true,
    metafile: true,
    legalComments: 'inline'
  });
}
