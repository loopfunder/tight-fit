import test from 'node:test';
import assert from 'node:assert/strict';
import { CuttingRoom, label, claimLink } from '../src/cutting-room.js';
import { planReplay } from '../src/sheet-replay.js';

const piece = {id:'t004',title:'An actual packing',author:'~maker',polygons:[{id:'blade',vertices:[[0,0],[1,0],[1,1]]}]};
const when = '2026-12-01T12:00:00Z';
const update = (live,events=[]) => ({cursor:'abc',live,events});
const event = (seq,kind) => ({seq,kind,item_id:piece.id,handle:'~maker',at:when});
test('a sheet goes from claimed to checked to pending until its published geometry arrives', () => {
 const room=new CuttingRoom();room.publish({entries:[],openSlots:[]});
 for(const state of ['claimed','submitted','checked','agreeing']){
  room.activity(update([{item_id:piece.id,handle:'~maker',state,since:when}]));
  assert.match(label(room.status(piece.id)),/maker/);
 }
 room.activity(update([], [event(2,'accepted')]));
 assert.equal(room.status(piece.id).state,'pending');assert.deepEqual(room.pieces(),[]);
 room.publish({entries:[piece],openSlots:[]});assert.deepEqual(room.pieces(),[piece]);assert.equal(room.placed(piece.id).handle,'~maker');
 room.activity(update([], [event(3,'removed')]));assert.deepEqual(room.pieces(),[]);
 room.activity(update([], [event(2,'accepted')]));assert.deepEqual(room.pieces(),[]);
});
test('release restores a named claim and the index can update offline',()=>{
 const room=new CuttingRoom();room.publish({entries:[],openSlots:[]});
 room.activity(update([{item_id:'t008',state:'claimed',handle:'~p'}]));room.activity(update([],[]));
 assert.equal(room.status('t008'),undefined);assert.equal(claimLink('t008'),'https://loopfunder.com/help-build/tight-fit?claim=t008');assert.equal(claimLink('bad'),null);
 room.publish({entries:[piece],openSlots:[]});assert.deepEqual(room.pieces(),[piece]);
});
test('replay leaves removals out: a refill arrives like any other layout',()=>{
 const seed={...piece,id:'t001'},removed={item_id:'t004',title:'Earlier packing',handle:'~first',accepted_at:when,removed_at:'2026-12-02T12:00:00Z'};
 const gone={item_id:'t009',title:'Gone for good',handle:'~other',accepted_at:when,removed_at:'2026-12-02T12:00:00Z'};
 const latest={item_id:'t004',title:'Desk ticket title',handle:'~maker',accepted_at:'2026-12-03T12:00:00Z',removed_at:null};
 const plan=planReplay([seed,piece],{items:[latest,removed,gone]});
 assert.equal(plan.length,2);
 assert.deepEqual(plan.frame(0).pieces,[]);assert.deepEqual(plan.frame(1).pieces,[seed]);
 for(let i=0;i<=plan.length;i++){assert.deepEqual(plan.frame(i).historical,[]);assert.notEqual(plan.frame(i).last?.remove,true);}
 assert.equal(plan.frame(2).last.row.title,'An actual packing');
 assert.deepEqual(plan.frame(plan.length).pieces,[seed,piece]);assert.equal(plan.frame(plan.length).pieces[1].polygons,piece.polygons);
});

test('presence is optional, excludes the current visitor and leaves when hidden', async t => {
 const {presence}=await import('../src/sheet-presence.js');
 const toggle={setAttribute(){}}, count={}, marks=[];
 const plate={getClientRects:()=>[{}],append(marker){marks.push(marker)}};
 const page={addEventListener(){},querySelectorAll:()=>[plate],createElement:()=>({style:{},setAttribute(){},remove(){marks.splice(marks.indexOf(this),1)}})};
 Object.defineProperty(globalThis,'document',{value:page,configurable:true});t.after(()=>delete globalThis.document);
 let joins=0,leaves=0;
 const fake=async()=>({async join(project,{onChange}){
   assert.equal(project,'tight-fit');joins++;
   onChange({enabled:true,count:2,selfKey:'self',visitors:[{key:'self',slot:'t008',x:0,y:7},{key:'other',slot:'t008',x:.5,y:7.5}]});
   return {move(){},leave(){leaves++}};
 }});
 const p=presence(id=>id==='people-toggle'?toggle:count,{matches:true,addEventListener(){}},fake);
 p.sync(true);await new Promise(setImmediate);assert.equal(joins,0);
 toggle.onclick();await new Promise(setImmediate);assert.equal(joins,1);assert.equal(count.textContent,'2 people here');assert.equal(marks.length,1);
 p.sync(false);await new Promise(setImmediate);assert.equal(leaves,1);assert.equal(marks.length,0);
});
