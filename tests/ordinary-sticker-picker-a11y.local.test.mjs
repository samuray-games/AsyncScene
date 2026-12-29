// Focused synthetic DOM contract, not browser/assistive-technology acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as docs from '../docs/ui/ordinary-sticker-picker.mjs';
import * as web from '../AsyncScene/Web/ui/ordinary-sticker-picker.mjs';

class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.attrib=new Map();this.events=new Map();this.textContent='';this.className='';this.value='';}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(name,value){this.attrib.set(name,String(value));}
  getAttribute(name){return this.attrib.get(name)??null;}
  addEventListener(name,fn){this.events.set(name,fn);}
  async click(){if(!this.disabled)await this.events.get('click')?.();}
}
const all=(root,fn)=>[...(fn(root)?[root]:[]),...root.children.flatMap(x=>all(x,fn))];
function setup(picker,canSend=true){
  const documentRef={createElement:tag=>new Element(tag)};
  const mount=new Element('mount');mount.ownerDocument=documentRef;
  mount.attachShadow=()=>mount.shadowRoot=new Element('shadow');
  const receipts=[];
  const api=picker.createStickerPicker({mount,assetBase:'/fixture',canSend,onSend:x=>receipts.push(x)});
  const cards=()=>all(mount.shadowRoot,x=>x.tagName==='article'&&x.className==='card');
  const cardFor=title=>cards().find(c=>all(c,x=>x.className==='name'&&x.textContent===title).length===1);
  const buttons=title=>all(cardFor(title),x=>x.tagName==='button');
  return {api,receipts,buttons,cards};
}
for(const [mirror,picker] of [['docs',docs],['web',web]]){
 test(mirror+' distinct sticker control names, visible labels and typed send',async()=>{
  const {api,receipts,buttons,cards}=setup(picker);
  assert.equal(picker.STICKERS.length,12);assert.equal(cards().length,12);
  const names=new Set();
  for(const sticker of picker.STICKERS){
   let [fav,send]=buttons(sticker.title);
   assert.equal(fav.textContent,'В избранное');assert.equal(fav.getAttribute('aria-pressed'),'false');
   assert.equal(fav.getAttribute('aria-label'),'В избранное: '+sticker.title);
   assert.equal(send.textContent,'Отправить');assert.equal(send.getAttribute('aria-label'),'Отправить: '+sticker.title);
   names.add(fav.getAttribute('aria-label'));names.add(send.getAttribute('aria-label'));
   await fav.click();
   [fav,send]=buttons(sticker.title);
   assert.equal(fav.textContent,'Убрать из избранного');assert.equal(fav.getAttribute('aria-pressed'),'true');
   assert.equal(fav.getAttribute('aria-label'),'Убрать из избранного: '+sticker.title);
   assert.deepEqual(api.getFavorites(),[sticker.id]);assert.equal(send.getAttribute('aria-label'),'Отправить: '+sticker.title);
   await fav.click();
   [fav,send]=buttons(sticker.title);
   assert.equal(fav.getAttribute('aria-pressed'),'false');assert.equal(fav.getAttribute('aria-label'),'В избранное: '+sticker.title);
   await send.click();
   assert.deepEqual(receipts.at(-1),{stickerId:sticker.id});
  }
  assert.equal(names.size,24);assert.equal(receipts.length,12);assert.equal(api.getFavorites().length,0);
 });
 test(mirror+' not-ready send still has meaningful disabled name',()=>{
  const {buttons}=setup(picker,false);
  for(const s of picker.STICKERS){const [,send]=buttons(s.title);assert.equal(send.disabled,true);assert.equal(send.getAttribute('aria-label'),'Отправить: '+s.title);}
 });
}
