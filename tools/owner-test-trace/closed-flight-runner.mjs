// Test-only exact base overlay. No files in the checkout are written.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {execFileSync,spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {buildBundle,buildIndex} from "./closed-flight-build.mjs";
const BASE="014869c335ccfaaebeead1610e8b82a52c57f487",trees=["docs","AsyncScene/Web"];
const dir=path.dirname(fileURLToPath(import.meta.url)),repo=path.resolve(dir,"../..");
const git=(...args)=>execFileSync("git",args,{cwd:repo,maxBuffer:32*1024*1024});
const blob=bytes=>createHash("sha1").update(Buffer.from("blob "+bytes.length+"\0")).update(bytes).digest("hex");
const sha256=bytes=>createHash("sha256").update(bytes).digest("hex");
const toolFiles=["closed-flight-boot.patch","closed-flight-bootstrap.js","closed-flight-browser.test.mjs","closed-flight-build.mjs","closed-flight-bundle.js","closed-flight-index.html","closed-flight-local.test.mjs","closed-flight-runner.mjs","closed-flight-scope.patch","closed-flight-short-spor.patch","closed-flight-own-message.patch","closed-flight-own-message.test.mjs"];
const sourcePins={
 "docs/index.html":"31bd28b3db25e9d59f56a7b0e5346b8bee45de92",
 "AsyncScene/Web/index.html":"31bd28b3db25e9d59f56a7b0e5346b8bee45de92",
 "docs/conflict/conflict-core.js":"cd86721da212b9bc1000d77419dd340ee4e38d30",
 "AsyncScene/Web/conflict/conflict-core.js":"cd86721da212b9bc1000d77419dd340ee4e38d30",
 "docs/conflict/conflict-api.js":"c5a4ce92f3b79e0ece522f6df42fbd7114a93117",
 "AsyncScene/Web/conflict/conflict-api.js":"54bb0969ddb08ea79b2126764f171d1282468857",
 "docs/util.js":"eeed3319b9325afa3a14d3c64d120c33704dd3e5",
 "AsyncScene/Web/util.js":"eeed3319b9325afa3a14d3c64d120c33704dd3e5",
 "docs/conflict/local-draft-duel.js":"7ea4470c4969834b683823db5f3c2522f7a68987",
 "AsyncScene/Web/conflict/local-draft-duel.js":"7ea4470c4969834b683823db5f3c2522f7a68987",
 "docs/conflict/tactical-resolver.js":"be66af4ca1075653261d37d7384108a48fe9de1a",
 "AsyncScene/Web/conflict/tactical-resolver.js":"be66af4ca1075653261d37d7384108a48fe9de1a",
 "docs/ui/ordinary-history.js":"b97b459e262b74b1d2964588acceb24b89cf39c8",
 "AsyncScene/Web/ui/ordinary-history.js":"b97b459e262b74b1d2964588acceb24b89cf39c8",
 "docs/ordinary-world.js":"b959e96e3b0a1bbe18a3abe4b67ac0927ff28593",
 "AsyncScene/Web/ordinary-world.js":"b959e96e3b0a1bbe18a3abe4b67ac0927ff28593",
 "docs/ui/ui-chat.js":"9eb2f9124e09a2dac2db69c132d753b519836052",
 "AsyncScene/Web/ui/ui-chat.js":"9eb2f9124e09a2dac2db69c132d753b519836052",
 "docs/ui/ui-dm.js":"40858f200d9b7dcb193b59386c7acc5be91fba0d",
 "AsyncScene/Web/ui/ui-dm.js":"40858f200d9b7dcb193b59386c7acc5be91fba0d",
 "docs/ui/ui-core.js":"cae5dcc7ca37e625b2d48bdac6c386ad2b52eb31",
 "AsyncScene/Web/ui/ui-core.js":"cae5dcc7ca37e625b2d48bdac6c386ad2b52eb31",
 "docs/ui/ordinary-stickers.js":"c0dbffc872e3f1ca1f7358bd13c3460db134c978",
 "AsyncScene/Web/ui/ordinary-stickers.js":"c0dbffc872e3f1ca1f7358bd13c3460db134c978",
 "docs/ui/ui-boot.js":"4a712133d40814533dfcb8a64c956732edb74785",
 "AsyncScene/Web/ui/ui-boot.js":"c792abe5e44079d60a93ca385f2d12fb3f0ac693",
 "tools/owner-test-trace/recorder.mjs":"c404446aa2941f55a92baaaee01ae1f62de94f7b",
 "tools/owner-test-trace/trace-parser.mjs":"837603ba8badd228a30d277ff3d93807ccea95cf",
 "tools/owner-test-trace/browser-observers.mjs":"010424b33c96d6170d77e0bf381014c0a77225f3",
 "tools/owner-test-trace/browser-trace-check.cjs":"e2ab607bfcff6c88b9377c5fd0219c94286ba606",
 "package.json":"5f039e31a08d27f60fc74b3c165d91c63f353473",
 "package-lock.json":"097a8718603ec576fcb62a7007593a20649a4526"
};
const shortCorePin="f59aba09dfb50ceef5c1a8b44c416fa7e678f540",shortApiPins={docs:"904197b7805ed971efd3944c0fbf183652583a65","AsyncScene/Web":"87bf9c5403153f71611655ab87bf67786f1e6554"};
const scopePin="256a004df141a56fb4f79da5b38ed2730837a512";
const ownOverlayPins={"ordinary-world.js":"25f810c67d3fdabfbf633b723d8fdae961cd89dc","ui/ui-chat.js":"f5ad093fb03cb0a731713d227dfdfa1e470ee939","ui/ui-dm.js":"0d7dad6fa5e8e310654746d454dc0d43ba966b95"};
const parserPath="tools/owner-test-trace/trace-parser.mjs",parserCandidatePin="99d7d707d95837e95cad5fa5910746fc1178869d";
const bootPins={"docs":"174d59a29e449d3054a51bf422bf459288a76e41","AsyncScene/Web":"e4530606768d78d6c89d44cd7c4680507774086b"};
const bundle=fs.readFileSync(path.join(dir,"closed-flight-bundle.js")),html=fs.readFileSync(path.join(dir,"closed-flight-index.html"));
assert.equal(sha256(bundle),"fb950dc86dec882bb3809deaa96348d9fee65ade9431a9b170570b68a39e0a61");
assert.equal(sha256(html),"887ba5603a0b0829a1f5fa43ff4196e693372ef78f5e25b07829fc487786fc85");
assert.equal(sha256(fs.readFileSync(path.join(dir,"closed-flight-boot.patch"))),"8b9f6417f0c2a090d7ee9c658f1aa13ff095918a3073186de29f3e493bbc42e5");
assert.equal(sha256(fs.readFileSync(path.join(dir,"closed-flight-scope.patch"))),"4846c760ee3aa0c692eaaa7f2ca38381cb195979cbeeeb9b32747ab9641d9191");
assert.equal(sha256(fs.readFileSync(path.join(dir,"closed-flight-short-spor.patch"))),"5b6b8a37ee5cea6fc90103714ace09e1ca77bd9f12de464d7eca817641cae4d7");
assert.equal(sha256(fs.readFileSync(path.join(dir,"closed-flight-own-message.patch"))),"ddb410e851c59f92aa8e037acf2ef6ef597e4129de775b53d483166924f7812e");
const head=git("rev-parse","HEAD").toString().trim();assert.equal(head,process.env.EXPECTED_SHA,"exact checked-out candidate revision required");
git("cat-file","-e",BASE+"^{commit}");git("merge-base","--is-ancestor",BASE,head);
assert.equal(git("rev-parse",BASE+":.github/workflows/owner-test-trace.yml").toString().trim(),"b077251acdeed51e926cdd556f07cd71dd35b05e");
const changes=git("diff","--name-status","--no-renames",BASE,head).toString().trim().split("\n").filter(Boolean);
const expected=[...toolFiles.map(n=>"A\ttools/owner-test-trace/"+n),"M\t"+parserPath];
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
 const candidateHash=file===parserPath?parserCandidatePin:expectedHash;
 assert.equal(git("rev-parse",BASE+":"+file).toString().trim(),expectedHash,file+" base");
 assert.equal(git("rev-parse",head+":"+file).toString().trim(),candidateHash,file+" candidate");
 assert.equal(blob(fs.readFileSync(path.join(repo,file))),candidateHash,file+" working bytes");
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
 const patch=path.join(dir,"closed-flight-boot.patch"),scope=path.join(dir,"closed-flight-scope.patch"),short=path.join(dir,"closed-flight-short-spor.patch");
 execFileSync("git",["apply","--check",patch,scope,short],{cwd:overlay});
 execFileSync("git",["apply",patch,scope,short],{cwd:overlay});
 for(const tree of trees){
  assert.equal(blob(fs.readFileSync(path.join(overlay,tree,"ui/ui-boot.js"))),bootPins[tree],tree+" exact reviewed boot overlay");
  assert.equal(blob(fs.readFileSync(path.join(overlay,tree,"ordinary-world.js"))),scopePin,tree+" exact diagnostic scope overlay");
  assert.equal(blob(fs.readFileSync(path.join(overlay,tree,"conflict/conflict-core.js"))),shortCorePin);
  assert.equal(blob(fs.readFileSync(path.join(overlay,tree,"conflict/conflict-api.js"))),shortApiPins[tree]);
 }
 const ownBaseScope=path.join(tmp,"ordinary-world-own-baseline.js");
 fs.copyFileSync(path.join(overlay,"docs/ordinary-world.js"),ownBaseScope);
 assert.equal(blob(fs.readFileSync(ownBaseScope)),scopePin);
 const ownPatch=path.join(dir,"closed-flight-own-message.patch");
 execFileSync("git",["apply","--check",ownPatch],{cwd:overlay});
 execFileSync("git",["apply",ownPatch],{cwd:overlay});
 for(const tree of trees){
  for(const [file,hash] of Object.entries(ownOverlayPins))assert.equal(blob(fs.readFileSync(path.join(overlay,tree,file))),hash,tree+"/"+file+" exact own-message overlay");
  assert.equal(blob(fs.readFileSync(path.join(overlay,tree,"conflict/conflict-core.js"))),shortCorePin);
  assert.equal(blob(fs.readFileSync(path.join(overlay,tree,"conflict/conflict-api.js"))),shortApiPins[tree]);
  fs.writeFileSync(path.join(overlay,tree,"index.html"),html);
  fs.writeFileSync(path.join(overlay,tree,"owner-flight-recorder.closed-local.js"),bundle,{flag:"wx"});
 }
 // All original files outside the explicitly pinned closed overlays remain exact.
 for(const {name,hash} of records){
  if(trees.some(t=>name===t+"/index.html"||name===t+"/ui/ui-boot.js"||name===t+"/ordinary-world.js"||name===t+"/conflict/conflict-core.js"||name===t+"/conflict/conflict-api.js"||name===t+"/ui/ui-chat.js"||name===t+"/ui/ui-dm.js"))continue;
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
 const vmRun=spawnSync(process.execPath,["--test",path.join(testDir,"closed-flight-local.test.mjs")],{cwd:testTree,env:{...process.env,POLEMIA_TEST_SCOPE_SOURCE:path.join(overlay,"docs/ordinary-world.js"),POLEMIA_TEST_SHORT_SOURCE_ROOT:overlay},encoding:"utf8",maxBuffer:8*1024*1024});
 process.stdout.write(vmRun.stdout||"");process.stderr.write(vmRun.stderr||"");assert.equal(vmRun.status,0,"actual local session proof VM must pass");
 assert.equal((vmRun.stdout||"").split("\n").filter(line=>line==="R1013_R2_ACTUAL_LOCAL_SESSION_PROOF_PASS").length,1);
 assert.equal((vmRun.stdout||"").split("\n").filter(line=>line==="R1017_VM_MODAL_CONTROL_LIFECYCLE_PASS").length,1);
 for(const tree of trees)assert.equal((vmRun.stdout||"").split("\n").filter(line=>line==="R1014_ACTUAL_SHORT_SPOR_SOURCE_BOUNDARY_PASS "+tree).length,1);
 // The same closed bundle also drives the exact own-message VM on each
 // mirror, including one shared-recorder own send + real short dispute.
 for(const tree of trees){
  const ownRun=spawnSync(process.execPath,["--test",path.join(testDir,"closed-flight-own-message.test.mjs")],{cwd:testTree,env:{...process.env,POLEMIA_TEST_OWN_SOURCE_ROOT:overlay,POLEMIA_TEST_OWN_BASE_ROOT:repo,POLEMIA_TEST_OWN_BASE_SCOPE_SOURCE:ownBaseScope,POLEMIA_TEST_OWN_TREE:tree},encoding:"utf8",maxBuffer:8*1024*1024});
  process.stdout.write(ownRun.stdout||"");process.stderr.write(ownRun.stderr||"");assert.equal(ownRun.status,0,"actual own-message source VM must pass");
  assert.equal((ownRun.stdout||"").split("\n").filter(line=>line==="COMBINED_OWN_AND_SHORT_SPOR_VM_PASS "+tree).length,1);
 }
 const engine=process.env.BROWSER_ENGINE;assert.ok(["chromium","webkit"].includes(engine));
 if(engine==="chromium")assert.ok(process.env.CHROMIUM,"existing CI Chromium executable path required");
 const run=spawnSync(process.execPath,["--test",path.join(testDir,"closed-flight-browser.test.mjs")],{
  cwd:testTree,env:{...process.env,POLEMIA_CLOSED_FULL_GAME_ROOT:overlay,POLEMIA_BROWSER:engine},encoding:"utf8",maxBuffer:8*1024*1024
 });
 process.stdout.write(run.stdout||"");process.stderr.write(run.stderr||"");
 assert.equal(run.status,0,"actual browser test must pass");
 for(const tree of trees)assert.equal((run.stdout||"").split("\n").filter(line=>line==="R1012_R2_FULL_GAME_BROWSER_PASS "+tree+" "+engine).length,1);
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
