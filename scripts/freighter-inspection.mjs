import assert from 'node:assert/strict';

export default async function inspect(play) {
  await play.page.evaluate(()=>{
    const url=new URL(location.href);
    url.searchParams.set('room-lab','');
    url.searchParams.set('seed','42');
    url.searchParams.set('room','RM-S02');
    history.replaceState(null,'',url);
  });
  await play.reload();
  const ready=()=>play.waitFor(s=>s.active&&s.ready,{read:'freighter',timeoutMs:90000});
  await ready();
  await play.mouse.click([.5,.5]);
  const initial=await play.state('salvage');
  await play.keyboard.press('KeyF');
  await play.waitFor(s=>s.opened===1,{read:'freighter'});
  await play.keyboard.hold('KeyW',s=>Math.hypot(s.position[0]-initial.position[0],s.position[2]-initial.position[2])>1.65,{read:'salvage'});
  await play.screenshot('through-open-bulkhead');
  await ready();
  await play.keyboard.press('KeyF');
  await play.waitFor(s=>s.opened===0&&s.ready,{read:'freighter'});
  await play.keyboard.press('KeyF');
  await play.waitFor(s=>s.opened===1&&s.ready,{read:'freighter'});
  await play.keyboard.press('PageUp');
  await play.keyboard.press('PageUp');
  await play.waitFor(s=>s.view===4&&s.ready,{read:'freighter'});
  await play.keyboard.hold('KeyC',s=>s.position[1]<-34.2,{read:'salvage',timeoutMs:15000});
  assert.ok((await play.screenshot('shaft-bottom')).rendered);
}
