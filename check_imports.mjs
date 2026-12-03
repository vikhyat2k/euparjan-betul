import fs from 'fs';
import path from 'path';

function walkDir(dir, callback) {
  fs.readdirSync(dir).forEach(f => {
    let dirPath = path.join(dir, f);
    let isDirectory = fs.statSync(dirPath).isDirectory();
    isDirectory ? walkDir(dirPath, callback) : callback(dirPath);
  });
}

const unimportedCache = {};

walkDir('./src', (filePath) => {
  if (!filePath.endsWith('.jsx')) return;
  const content = fs.readFileSync(filePath, 'utf8');
  
  // Extract all imports: import { A, B } from ... or import A from ...
  const imports = new Set();
  const importRegex = /import\s+(?:{([^}]+)}|([a-zA-Z0-9_]+))\s+from/g;
  let match;
  while ((match = importRegex.exec(content)) !== null) {
    if (match[1]) {
      match[1].split(',').forEach(i => imports.add(i.trim()));
    }
    if (match[2]) {
      imports.add(match[2].trim());
    }
  }
  
  // Extract all JSX tags: <Tag ... or <Tag>
  const jsxTags = new Set();
  const jsxRegex = /<([A-Z][a-zA-Z0-9_]*)(?:>|\s|\/)/g;
  while ((match = jsxRegex.exec(content)) !== null) {
    jsxTags.add(match[1]);
  }
  
  const unimported = [...jsxTags].filter(tag => !imports.has(tag) && tag !== 'React' && tag !== 'Fragment');
  if (unimported.length > 0) {
    unimportedCache[filePath] = unimported;
  }
});

console.log(JSON.stringify(unimportedCache, null, 2));
process.exit(0);
