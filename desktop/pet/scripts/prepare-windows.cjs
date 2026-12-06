const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

module.exports = function prepareWindows() {
  const pet = path.resolve(__dirname, '..');
  const classroom = path.resolve(pet, '../classroom');
  const runtime = path.join(pet, 'node_modules/node-win-x64/bin/node.exe');
  execFileSync(runtime, ['-e', "require('node:sqlite')"], { stdio: 'inherit' });
  for (const [entry, args] of [
    ['typescript/bin/tsc', ['--noEmit']],
    ['vite/bin/vite.js', ['build']],
  ]) {
    execFileSync(process.execPath, [path.join(classroom, 'node_modules', entry), ...args], {
      cwd: classroom, stdio: 'inherit',
    });
  }
  const source = path.join(classroom, 'dist');
  const destination = path.join(pet, 'classroom/dist');
  fs.accessSync(path.join(source, 'index.html'));
  fs.accessSync(path.join(source, 'quiz-bank/quiz-bank.json'));
  fs.rmSync(destination, { recursive: true, force: true });
  fs.cpSync(source, destination, { recursive: true });
};
