// Offline DOM tests. These do not start a browser or request external resources.
const {JSDOM}=require('jsdom');
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'..');const script=fs.readFileSync(path.join(root,'static/app.js'),'utf8');
const data=JSON.parse(fs.readFileSync(path.join(root,'locations.json'),'utf8'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function page(route){
 const file=path.join(root,'_site',route,'index.html');
 const dom=new JSDOM(fs.readFileSync(file,'utf8'),{runScripts:'outside-only',url:'https://example.invalid/my-repository/'+(route?route+'/':''),pretendToBeVisual:true});
 const w=dom.window;w.fetch=async url=>{const u=new URL(url,w.location);assert(u.pathname.startsWith('/my-repository/static/'),'Asset escaped repository subpath');return {ok:true,json:async()=>JSON.parse(fs.readFileSync(path.join(root,u.pathname.replace('/my-repository/','')),'utf8'))};};
 w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
 w.eval(script);await tick();return dom;
}
(async()=>{
 let dom=await page(''),w=dom.window,d=w.document;
 assert.equal(d.querySelectorAll('#trail-options input').length,3);
 // The list shows every place; it is no longer cut into pages of 30.
 assert.equal(d.querySelectorAll('#locations-list .place-card').length,data.length);
 // Two kinds of pin only.
 assert.deepEqual([...new Set([...d.querySelectorAll('#locations-list .pin')].map(x=>x.classList[1]))].sort(),['pin-nto','pin-other']);
 // Every place has its own pin, and none disappears behind another: from the whole country to street level, for all places and for a filter.
 const {arrange}=w.TrailAtlas;
 const project=(l,zoom)=>{const s=256*2**zoom;return [(l.longitude/360+.5)*s,(.5-Math.log(Math.tan(Math.PI/4+l.latitude*Math.PI/360))/(2*Math.PI))*s];};
 for(const [zoom,smallest] of [[6.2,10],[7.5,20],[8.5,26],[10,30],[13,30],[17,30]])for(const places of [data,data.filter(l=>l.sto_nto)]){
  const spots=places.map(l=>project(l,zoom)),{size,moves}=arrange(spots);
  assert.equal(moves.length,places.length);assert(size>=smallest,`Pins of ${size}px at zoom ${zoom}`);
  const at=spots.map(([x,y],i)=>[x+moves[i][0],y+moves[i][1]]);
  at.forEach((p,i)=>{for(let j=0;j<i;j++)assert(Math.hypot(p[0]-at[j][0],p[1]-at[j][1])>size*.6,`${places[i].name_bg} hides ${places[j].name_bg} at zoom ${zoom}`);});
 }
 assert.equal(arrange([]).size,30);
 // The search for the right size always ends, at every zoom step and for any number of pins.
 for(let zoom=5;zoom<=12;zoom+=.25)for(const count of [1,2,60,data.length])assert.equal(arrange(data.slice(0,count).map(l=>project(l,zoom))).moves.length,count);
 // Every type of place has its own icon, which the list and the map share.
 const icons=fs.readFileSync(path.join(root,'static/icons.svg'),'utf8');
 for(const use of d.querySelectorAll('#locations-list .pin use')){const id=use.getAttribute('href').split('#')[1];assert(icons.includes(`id="${id}"`),'No icon for '+id);}
 // The list is one keyboard stop, and arrow keys move inside it.
 const stops=()=>[...d.querySelectorAll('#locations-list [tabindex="0"]')];assert.equal(stops().length,1);
 stops()[0].focus();d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
 assert.equal(d.activeElement,d.querySelectorAll('#locations-list .place-card')[1]);d.activeElement.click();assert.equal(d.querySelectorAll('[aria-selected=true]').length,1);
 // A rebuilt list shows the selected place, or starts at the top. It never stays scrolled past its end.
 const box=d.querySelector('.panel-scroll'),seen=[];w.Element.prototype.scrollIntoView=function(){seen.push(this.dataset.id);};
 const chosenId=d.querySelector('[aria-selected=true]').dataset.id;d.querySelector('input[name=order][value=type]').click();assert.equal(seen.at(-1),chosenId);
 box.scrollTop=900;
 d.querySelector('#category').value='Museum';d.querySelector('#category').dispatchEvent(new w.Event('change'));assert.equal(box.scrollTop,0);
 d.querySelector('#search').value='Плевен';d.querySelector('#search').dispatchEvent(new w.Event('input'));
 const filtered=data.filter(l=>l.category==='Museum'&&l.name_bg.toLowerCase().includes('плевен'));
 assert.equal(d.querySelectorAll('#locations-list .place-card').length,filtered.length);
 assert(w.location.search.includes('category=Museum')&&w.location.search.includes('search='));
 d.querySelector('#trails-only').checked=true;d.querySelector('#trails-only').dispatchEvent(new w.Event('change'));assert.equal(d.querySelector('#map-count').textContent,'Personal hikes');dom.window.close();
 dom=await page('city_search');w=dom.window;d=w.document;
 const form=d.querySelector('#city-form');assert.equal(form.querySelector('button').disabled,false);
 d.querySelector('#city').value='град Плевен';d.querySelector('#km').value='30';form.dispatchEvent(new w.Event('submit',{cancelable:true}));
 assert.equal(d.querySelectorAll('#nearby-results .place-card').length,15);
 assert(d.querySelector('#nearby-title').textContent.includes('Pleven'));assert(d.querySelectorAll('#nearby-results .badge').length>0);
 const labels=[...d.querySelectorAll('#nearby-results .place-name')].map(x=>x.textContent);assert(labels.every(x=>x.trim()));
 assert(labels.some(x=>x.includes('Панорама')));assert.equal(d.querySelector('#city-error').hidden,true);
 d.querySelector('#city').value='unknown-city';d.querySelector('#city-id').value='';form.dispatchEvent(new w.Event('submit',{cancelable:true}));assert.equal(d.querySelector('#city-error').hidden,false);assert.equal(d.querySelector('#nearby-section').hidden,true);dom.window.close();
 dom=await page('hall_of_fame');d=dom.window.document;assert.equal(d.querySelectorAll('.diploma').length,5);d.querySelector('.diploma').click();assert(d.querySelector('dialog').hasAttribute('open'));d.querySelector('#close-dialog').click();assert(!d.querySelector('dialog').hasAttribute('open'));dom.window.close();
 dom=await page('add');d=dom.window.document;assert.equal(d.querySelectorAll('form[method=post]').length,0);assert.equal(d.querySelector('.form-panel .button').href,'http://127.0.0.1:5000/add');dom.window.close();
 console.log('Offline frontend checks passed: three routes, full place list, two kinds of pin, keyboard list, combined filters, repository-relative assets, Pleven search (15 named results), error state, diploma dialog, static editor handoff.');
})().catch(e=>{console.error(e);process.exit(1)});
