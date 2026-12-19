import assert from "node:assert/strict";
import { orderedGames } from "../src/utils/gameTop.ts";

const game = n => ({uid:"db:"+n,itemId:String(n)});
const saved = [game(2),game(1),game(3),{uid:"custom:game:4",itemId:"4"}];
const live = [game(1),game(2),game(5)];
assert.deepEqual(orderedGames(saved,live).map(x=>x.itemId),["2","1","4","5"]);
assert.deepEqual(orderedGames(saved,[...live,{uid:"db:9",itemId:"3"}]).map(x=>x.itemId),["2","1","4","5","3"]);
assert.equal(orderedGames([],Array.from({length:51},(_,i)=>game(i))).length,50);
console.log("OK: game ranking, removals, legacy entries, re-addition and capacity");
