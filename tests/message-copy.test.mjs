import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('user and assistant messages expose one-click copy controls',async()=>{
  const source=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
  assert.match(source,/data-copy-message/);
  assert.match(source,/navigator\.clipboard\?\.writeText/);
  const buttons=source.match(/message-copy-action[^>]*data-copy-message/g) || [];
  assert.ok(buttons.length>=2,'both user and assistant messages should render copy controls');
  assert.ok((source.match(/复制消息/g) || []).length>=2,'both copy buttons should expose 复制消息 labels');
});
