// Test-only exact base overlay. No files in the checkout are written.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {execFileSync,spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {buildBundle,buildIndex} from "./closed-flight-build.mjs";
const BASE="871e1aef9c90eedc61f1e5a2876fd18f6a602dc8",trees=["docs","AsyncScene/Web"];
const dir=path.dirname(fileURLToPath(import.meta.url)),repo=path.resolve(dir,"../..");
const git=(...args)=>execFileSync("git",args,{cwd:repo,maxBuffer:32*1024*1024});
const blob=bytes=>createHash("sha1").update(Buffer.from("blob "+bytes.length+"\0")).update(bytes).digest("hex");
const sha256=bytes=>createHash("sha256").update(bytes).digest("hex");
const toolFiles=["closed-flight-boot.patch","closed-flight-bootstrap.js","closed-flight-browser.test.mjs","closed-flight-build.mjs","closed-flight-bundle.js","closed-flight-index.html","closed-flight-local.test.mjs","closed-flight-runner.mjs","closed-flight-scope.patch"];
const sourcePins={
 "docs/index.html":"3a40c98fbf62342809709b5df0d74971f939bfd8",
 "AsyncScene/Web/index.html":"3a40c98fbf62342809709b5df0d74971f939bfd8",
 "docs/ordinary-world.js":"e867cef8c5de5f67d406a3012ad57690083bca37",
 "AsyncScene/Web/ordinary-world.js":"e867cef8c5de5f67d406a3012ad57690083bca37",
 "docs/ui/ui-boot.js":"ee236c496dc8f58e7674ce09c7dd327c6a4934d8",
 "AsyncScene/Web/ui/ui-boot.js":"977741c9ae51c5fa11f5397e3681ea0da0ad664d",
 "tools/owner-test-trace/recorder.mjs":"c404446aa2941f55a92baaaee01ae1f62de94f7b",
 "tools/owner-test-trace/trace-parser.mjs":"837603ba8badd228a30d277ff3d93807ccea95cf",
 "tools/owner-test-trace/browser-observers.mjs":"010424b33c96d6170d77e0bf381014c0a77225f3",
 "tools/owner-test-trace/browser-trace-check.cjs":"f400bffe12f8bf36f656bb257a3bc89050097e0b",
 "package.json":"5f039e31a08d27f60fc74b3c165d91c63f353473",
 "package-lock.json":"097a8718603ec576fcb62a7007593a20649a4526"
};
const scopePin="95c159c02e8d247297f960e011fceeb2e88c7c9a";
const bootPins={"docs":"f51ce26a88aaa9cb21894692b46255bea0697db4","AsyncScene/Web":"05969960ad0c8995967c0090846d5b49124ed835"};
const bundle=fs.readFileSync(path.join(dir,"closed-flight-bundle.js")),html=fs.readFileSync(path.join(dir,"closed-flight-index.html"));
assert.equal(sha256(bundle),"6565cf840c864113cacef9a07a814daa7b2c9750da1f1ff5a9a8f86b60c8bc5e");
assert.equal(sha256(html),"559c865dd9f3b6281a99a5da00cd16782b54dad975dc64b5b0705293eeba7dde");
assert.equal(sha256(fs.readFileSync(path.join(dir,"closed-flight-boot.patch"))),"8189b7a3fd01fcb2bb712b0d368e2e8c999b3dc52ddfa62095c8bd955824a5a1");
assert.equal(sha256(fs.readFileSync(path.join(dir,"closed-flight-scope.patch"))),"dd883cbdcec438b0690597713db9cf0f7b867d0a6805c534a7db1a9d499c20bc");
const head=git("rev-parse","HEAD").toString().trim();assert.equal(head,process.env.EXPECTED_SHA,"exact checked-out candidate revision required");
git("cat-file","-e",BASE+"^{commit}");git("merge-base","--is-ancestor",BASE,head);
assert.equal(git("rev-parse",BASE+":.github/workflows/owner-test-trace.yml").toString().trim(),"7dbc21d3f1ce8062edff11a0ac932803fa6b69cf");
const changes=git("diff","--name-status","--no-renames",BASE,head).toString().trim().split("\n").filter(Boolean);
const expected=toolFiles.map(n=>"A\ttools/owner-test-trace/"+n);
// A later explicitly reviewed workflow addition may be in the same candidate.
// This runner does not authorize, generate or change that workflow.
const workflow="M\t.github/workflows/owner-test-trace.yml";
assert.deepEqual(changes.filter(x=>x!==workflow).sort(),expected.sort());
// npm ci on Linux removes the tracked macOS-only optional dependency and
// refreshes npm's generated hidden lock. Do not reset or ignore source edits.
const dirtyParts=git("diff","--name-status","--no-renames","-z","HEAD").toString().split("\0").filter(Boolean);
assert.equal(dirtyParts.length%2,0,"tracked diff shape");
const dirty=[];for(let i=0;i<dirtyParts.length;i+=2)dirty.push({status:dirtyParts[i],file:dirtyParts[i+1]});
function verifyNpmNormalization(changes,{platform,exists}){
 const optional=new Set(["LICENSE","README.md","fsevents.d.ts","fsevents.js","fsevents.node","package.json"].map(n=>"node_modules/fsevents/"+n));
 for(const entry of changes){
  const accepted=platform==="linux"&&((entry.status==="M"&&entry.file==="node_modules/.package-lock.json")||
    (entry.status==="D"&&optional.has(entry.file)&&!exists(entry.file)));
  assert.ok(accepted,"unexpected tracked change: "+entry.status+" "+entry.file);
 }
}
verifyNpmNormalization(dirty,{platform:process.platform,exists:file=>fs.existsSync(path.join(repo,file))});
if(dirty.length)console.log("R1015_KNOWN_NPM_PLATFORM_NORMALIZATION",dirty.map(x=>x.status+":"+x.file).sort().join(" "));
else console.log("R1015_TRACKED_CHECKOUT_CLEAN");
for(const [file,expectedHash] of Object.entries(sourcePins)){
 for(const ref of [BASE,head])assert.equal(git("rev-parse",ref+":"+file).toString().trim(),expectedHash,file);
 assert.equal(blob(fs.readFileSync(path.join(repo,file))),expectedHash,file+" working bytes");
}
// Verify installed runtime against the pinned root lock and every tracked
// Playwright source byte. npm ci is the existing lock-integrity verifier.
const lock=JSON.parse(fs.readFileSync(path.join(repo,"package-lock.json"),"utf8"));
const hidden=JSON.parse(fs.readFileSync(path.join(repo,"node_modules/.package-lock.json"),"utf8"));
assert.equal(lock.packages?.["node_modules/fsevents"]?.optional,true);
assert.deepEqual(lock.packages["node_modules/fsevents"].os,["darwin"]);
function verifyLockedRuntimePackage(name,expectedVersion,rootLock,installedLock,metadata){
 const key="node_modules/"+name,ref=rootLock.packages?.[key],actual=installedLock.packages?.[key];
 assert.ok(ref&&actual&&metadata,"required installed locked runtime "+name);
 assert.equal(ref.version,expectedVersion);assert.equal(metadata.name,name);assert.equal(metadata.version,ref.version);
 for(const field of ["version","resolved","integrity"])assert.equal(actual[field],ref[field],name+" installed lock "+field);
}
for(const name of ["playwright","playwright-core"]){
 const packagePath=path.join(repo,"node_modules",name);
 assert.equal(fs.realpathSync(packagePath),packagePath,"runtime package must be actual checkout install");
 verifyLockedRuntimePackage(name,"1.58.2",lock,hidden,JSON.parse(fs.readFileSync(path.join(packagePath,"package.json"),"utf8")));
 const entries=git("ls-tree","-r","-z",head,"--","node_modules/"+name).toString().split("\0").filter(Boolean);
 assert.ok(entries.length>0,"tracked pinned runtime files required");
 for(const entry of entries){
  const match=/^(100644|100755) blob ([0-9a-f]{40})\t(.+)$/.exec(entry);assert.ok(match,"unexpected runtime file type");
  const file=path.join(repo,match[3]);assert.ok(fs.lstatSync(file).isFile());assert.equal(blob(fs.readFileSync(file)),match[2],match[3]);
 }
}
if(process.platform==="linux")assert.equal(fs.existsSync(path.join(repo,"node_modules/fsevents")),false,"macOS optional package must not be installed");
for(const file of toolFiles){const rel="tools/owner-test-trace/"+file;assert.equal(blob(fs.readFileSync(path.join(repo,rel))),git("rev-parse",head+":"+rel).toString().trim(),rel+" exact committed bytes");}
console.log("R1015_PINNED_INSTALLED_RUNTIME_PASS");
assert.deepEqual(Buffer.from(buildBundle()),bundle,"canonical rebuild must match exact bundle");
assert.deepEqual(Buffer.from(buildIndex(fs.readFileSync(path.join(repo,"docs/index.html"),"utf8"))),html,"exact index rebuild");
const inventory=git("ls-tree","-r","-z",BASE,"--",...trees);
assert.deepEqual(git("ls-tree","-r","-z",head,"--",...trees),inventory,"entire two game trees unchanged");
const records=inventory.toString().split("\0").filter(Boolean).map(line=>{
 const match=/^(100644|100755) blob ([0-9a-f]{40})\t(.+)$/.exec(line);
 if(!match)throw Error("Unsupported nonordinary game tree entry");return {hash:match[2],name:match[3]};
});
assert.ok(records.length>100,"full actual game source required");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"polemia-closed-flight-ci-"));
try{
 const tar=path.join(tmp,"source.tar"),overlay=path.join(tmp,"overlay");fs.mkdirSync(overlay);
 git("archive","--format=tar","--output="+tar,BASE,...trees);
 execFileSync("tar",["-xf",tar,"-C",overlay]);
 const names=[];
 function walk(rel){for(const item of fs.readdirSync(path.join(overlay,rel),{withFileTypes:true})){const n=rel?rel+"/"+item.name:item.name;if(item.isDirectory())walk(n);else if(item.isFile())names.push(n);else throw Error("unexpected nonordinary archive path");}}
 walk("");assert.deepEqual(names.sort(),records.map(x=>x.name).sort(),"no missing or extra archive files");
 for(const {name,hash} of records)assert.equal(blob(fs.readFileSync(path.join(overlay,name))),hash,name);
 const patch=path.join(dir,"closed-flight-boot.patch"),scope=path.join(dir,"closed-flight-scope.patch");
 execFileSync("git",["apply","--check",patch,scope],{cwd:overlay});
 execFileSync("git",["apply",patch,scope],{cwd:overlay});
 for(const tree of trees){
  assert.equal(blob(fs.readFileSync(path.join(overlay,tree,"ui/ui-boot.js"))),bootPins[tree],tree+" exact reviewed boot overlay");
  assert.equal(blob(fs.readFileSync(path.join(overlay,tree,"ordinary-world.js"))),scopePin,tree+" exact diagnostic scope overlay");
  fs.writeFileSync(path.join(overlay,tree,"index.html"),html);
  fs.writeFileSync(path.join(overlay,tree,"owner-flight-recorder.closed-local.js"),bundle,{flag:"wx"});
 }
 // All original files except the two precise overlays remain exact.
 for(const {name,hash} of records){
  if(trees.some(t=>name===t+"/index.html"||name===t+"/ui/ui-boot.js"||name===t+"/ordinary-world.js"))continue;
  assert.equal(blob(fs.readFileSync(path.join(overlay,name))),hash,name);
 }
 console.log("R1012_R2_EXACT_DISPOSABLE_OVERLAY_PASS",records.length,sha256(inventory));
 const testTree=path.join(tmp,"test-source");fs.mkdirSync(testTree);
 const testTar=path.join(tmp,"test-source.tar");
 git("archive","--format=tar","--output="+testTar,head,"tools/owner-test-trace");
 execFileSync("tar",["-xf",testTar,"-C",testTree]);
 const testEntries=git("ls-tree","-r","-z",head,"--","tools/owner-test-trace").toString().split("\0").filter(Boolean);
 for(const entry of testEntries){
  const match=/^(100644|100755) blob ([0-9a-f]{40})\t(.+)$/.exec(entry);assert.ok(match,"unexpected test source type");
  const file=path.join(testTree,match[3]);assert.ok(fs.lstatSync(file).isFile());assert.equal(blob(fs.readFileSync(file)),match[2],match[3]);
 }
 fs.symlinkSync(path.join(repo,"node_modules"),path.join(testTree,"node_modules"),"dir");
 const testDir=path.join(testTree,"tools/owner-test-trace");
 const vmRun=spawnSync(process.execPath,["--test",path.join(testDir,"closed-flight-local.test.mjs")],{cwd:testTree,env:{...process.env,POLEMIA_TEST_SCOPE_SOURCE:path.join(overlay,"docs/ordinary-world.js")},encoding:"utf8",maxBuffer:8*1024*1024});
 process.stdout.write(vmRun.stdout||"");process.stderr.write(vmRun.stderr||"");assert.equal(vmRun.status,0,"actual local session proof VM must pass");
 assert.equal((vmRun.stdout||"").split("\n").filter(line=>line==="R1013_R2_ACTUAL_LOCAL_SESSION_PROOF_PASS").length,1);
 const engine=process.env.BROWSER_ENGINE;assert.ok(["chromium","webkit"].includes(engine));
 if(engine==="chromium")assert.ok(process.env.CHROMIUM,"existing CI Chromium executable path required");
 const run=spawnSync(process.execPath,["--test",path.join(testDir,"closed-flight-browser.test.mjs")],{
  cwd:testTree,env:{...process.env,POLEMIA_CLOSED_FULL_GAME_ROOT:overlay,POLEMIA_BROWSER:engine},encoding:"utf8",maxBuffer:8*1024*1024
 });
 process.stdout.write(run.stdout||"");process.stderr.write(run.stderr||"");
 assert.equal(run.status,0,"actual browser test must pass");
 for(const tree of trees)assert.equal((run.stdout||"").split("\n").filter(line=>line==="R1012_R2_FULL_GAME_BROWSER_PASS "+tree+" "+engine).length,1);
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
