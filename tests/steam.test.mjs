import test from "node:test";
import assert from "node:assert/strict";
import steam from "../api/steam.js";

async function call(url, method = "GET") {
  const response = {
    setHeader(k, v) { this[k] = v; },
    end(body) { this.data = JSON.parse(body); },
  };
  await steam({url, method}, response);
  return response;
}

test("Steam adapter rejects invalid inputs before contacting Steam", async t => {
  const fetch = t.mock.method(globalThis, "fetch", () => { throw Error(); });
  assert.equal((await call("?app=12a")).statusCode, 400);
  assert.equal((await call("?q="+"a".repeat(121))).statusCode, 400);
  assert.equal((await call("/", "POST")).statusCode, 405);
  assert.equal(fetch.mock.callCount(), 0);
});

test("Steam details strip markup and omit private upstream fields", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({
    620:{success:true,data:{steam_appid:620, name:"Portal 2", about_the_game:"<p>Игра</p>",
      pc_requirements:{minimum:"<b>ОС</b><br>Windows"}, extra:"ignored"}},
  }));
  const r = await call("?app=620");
  assert.equal(r.data.description,"Игра");
  assert.equal(r.data.minimum,"ОС\nWindows");
  assert.equal(r.data.extra,undefined);
  assert.equal((await call("?app=123")).statusCode,404);
});

test("Search encodes the query and upstream failures are not cached", async t => {
  t.mock.method(globalThis, "fetch", async url => {
    if (new URL(url).searchParams.get("term") === "A&B") return Response.json({items:[
      {type:"app",id:1,name:"A&B"},{type:"sub",id:2}
    ]});
    return new Response(null,{status:429});
  });
  assert.equal((await call("?q=A%26B")).data.length,1);
  const failure=await call("/");
  assert.equal(failure.statusCode,502);
  assert.equal(failure["Cache-Control"],"no-store");
});

test("Steam shelves exclude hardware and repeated app IDs", async t => {
  const item = {type:0,id:620,name:"Portal 2"};
  t.mock.method(globalThis, "fetch", async () => Response.json({
    specials:{items:[item]},top_sellers:{items:[item,{type:0,id:2,name:"Steam Frame"}]},
  }));
  const result = await call("/");
  assert.deepEqual(result.data,[{app:620,name:"Portal 2"}]);
});
