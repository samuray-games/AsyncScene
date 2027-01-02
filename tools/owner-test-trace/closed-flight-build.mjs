import fs from "node:fs";
const read=name=>fs.readFileSync(new URL(name,import.meta.url),"utf8");
export function buildBundle(){
 let parser=read("trace-parser.mjs"),recorder=read("recorder.mjs"),observers=read("browser-observers.mjs");
 if((recorder.match(/^import \{validate\} from "\.\/trace-parser\.mjs";$/gm)||[]).length!==1)throw Error("source shape");
 recorder=recorder.replace(/^import \{validate\} from "\.\/trace-parser\.mjs";$/m,"");
 const body=[parser,recorder,observers].map(s=>s.replace(/^export function /gm,"function ")).join("\n");
 const output="(function(){\n"+body+"\n"+read("closed-flight-bootstrap.js")+"\n})();\n";
 if(/^import |^export /m.test(output))throw Error("standalone script source");
 return output;
}
export function buildIndex(index){
 const anchor='  <script src="ui/ui-color-mode.js?v=stage6_2_five_by_two_color_modes_20260804a"></script>';
 if(index.split(anchor).length!==2)throw Error("HTML anchor");
 return index.replace(anchor,'  <script data-owner-flight-recorder="closed-local-v1" src="owner-flight-recorder.closed-local.js?v=r1012"></script>\n'+anchor);
}
