import {build} from 'esbuild';
import assert from 'node:assert/strict';

// Two independent browser stores, one shared account database.
const rows = new Map(), files = new Map();
let online=true;
globalThis.backend = {
  storage:{from:()=>({
    upload:async(k,v)=>{files.set(k,v);return {};},
    download:async k=>({data:files.get(k)}),
    remove:async keys=>keys.forEach(k=>files.delete(k))
  })},
  from:()=>{
    const where={};
    let row,insert=false;
    return {
      select(){ return this; },
      eq(key,value){where[key]=value;return this;},
      async maybeSingle(){return online?{data:rows.get(where.user_id)}:{error:Error('offline')};},
      insert(data){insert=true;row=data;return this;},
      update(data){row=data;return this;},
      async single(){
        const prev=rows.get(row.user_id);
        if(insert?!!prev:prev?.revision!==where.revision || row.user_id!==where.user_id)
          return {error:Error('revision conflict')};
        rows.set(row.user_id,JSON.parse(JSON.stringify(row)));
        return {data:{revision:row.revision}};
      }
    };
  }
};
const result=await build({
  entryPoints:['src/pages/PinkGlassPage/utils/profile.ts'],bundle:true,platform:'node',format:'esm',write:false,
  plugins:[{name:'devices',setup(b){
    b.onResolve({filter:/^\.\/(supabaseClient|db)$/},a=>({path:a.path,namespace:'device'}));
    b.onLoad({filter:/.*/,namespace:'device'},a=>({contents:a.path==='./db'?
      'export const saveVideo=async(v,k)=>device.set(k,v),getVideo=async k=>device.get(k),deleteVideo=async k=>device.delete(k)':
      'export const supabase=globalThis.backend'}));
  }}]
});
const profile=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
globalThis.device=new Map();
const legacy=new Map();
globalThis.localStorage={getItem:k=>legacy.get(k),removeItem:k=>legacy.delete(k)};
legacy.set('pink_glass_settings',JSON.stringify({language:'en',customVideo:true,wallpaperRevision:11,pageLayout:{clock:{hidden:true}}}));
legacy.set('reversex_os_folders',JSON.stringify([{name:'Movies',id:'1',links:[]}]));
legacy.set('pink_glass_top_bar',JSON.stringify([{title:'Test',url:'https://example.org',customIconUrl:'data:image/png;base64,AA=='}]));
legacy.set('pink_glass_bg_index','1');
const video = new Blob([new Uint8Array(6291456),'end'],{type:'video/mp4'});
device.set('custom_video',video);
await profile.loadProfile('guest');
const first=await profile.claimGuest('account1');
assert.equal(files.size,2);
assert.equal((await profile.loadProfile('guest')).state.settings.customVideo,false);
assert.equal((await profile.loadProfile('account2')).state.settings.folders,undefined);
globalThis.device=new Map();
const second=await profile.loadProfile('account1');
assert.deepEqual(second.state,JSON.parse(JSON.stringify(first.state)));
assert.equal(second.state.settings.pageLayout.clock.hidden,true);
assert.equal(second.state.topLinks[0].customIconUrl,'data:image/png;base64,AA==');
assert.equal(second.state.settings.folders[0].name,'Movies');
assert.equal(second.state.bgIndex,1);
const restored=await profile.restoreMedia('account1',second.state.settings);
assert.equal(restored.size,video.size);
assert.equal(await restored.slice(-3).text(),'end');
const updated=await profile.commit('account1',{...second.state,topLinks:[]},second.revision);
await assert.rejects(profile.commit('account1',first.state,first.revision),/conflict/);
assert.deepEqual(rows.get('account1').data.topLinks,[]);
online=false;
assert.equal((await profile.loadProfile('account1')).offline,true);
globalThis.device=new Map();
await assert.rejects(profile.loadProfile('account1'),/offline/);
assert.equal(rows.get('account1').revision,updated.revision);
console.log('Registration, second device, account isolation, offline load, stale writes and multipart wallpaper passed');
