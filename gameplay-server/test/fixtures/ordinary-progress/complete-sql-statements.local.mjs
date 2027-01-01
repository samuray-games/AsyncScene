// Disposable D1 fixture loader: use SQLite's own statement-completeness
// parser, preserving trigger bodies and comments without skipping effects.
import {execFileSync} from 'node:child_process';
export function completeSqlStatements(source){
 return JSON.parse(execFileSync('python3',['-c',`import sys,sqlite3,json
buffer='';out=[]
for char in sys.stdin.read():
 buffer+=char
 if char==';' and sqlite3.complete_statement(buffer):
  out.append(buffer);buffer=''
if buffer.strip() and not all(x.strip().startswith('--') or not x.strip() for x in buffer.splitlines()):raise ValueError('incomplete SQL')
print(json.dumps(out))`],{input:source,encoding:'utf8'}));
}
