import { $, el, api, cover, message, detailURL } from './common.js';
const form = $('#bookForm');
const editId = new URLSearchParams(location.search).get('id');
const waiting = new URLSearchParams(location.search).get('list') === 'waitlist';
const endpoint = waiting ? 'waitlist' : 'books';
const initialFields = () => ({ year_read: waiting ? '' : new Date().getFullYear() });
if (waiting) {
  $('#pageTitle').textContent = 'A book for later.';
  $('#pageIntro').textContent = 'Find a book you might like to read and save it to your wait list.';
  document.title = "Add to wait list · Rebecca's Bookshelf";
  const addLink = document.querySelector('nav a[aria-current="page"]');
  addLink.href = 'add.html?list=waitlist'; addLink.textContent = 'Add to wait list';
  $('#saveBtn').textContent = 'Add to wait list';
  form.elements.namedItem('year_read').closest('label').hidden = true;
  const back = form.querySelector('a'); back.href = 'waitlist.html'; back.textContent = 'Back to wait list';
}
let currentBook = null;
let saveId = crypto.randomUUID();
let dirty = false;
let saving = false;
let loaded = false;
let searchController;
const fields = ['title', 'author', 'year_read', 'published_year', 'genre', 'coverURL', 'notes'];
function fill(book) { fields.forEach(key => { form.elements.namedItem(key).value = book[key] ?? ''; }); }
function revealEditor() { $('#loginPanel').hidden = true; $('#editor').hidden = false; $('#sessionMessage').textContent = ''; }
function requireLogin(text) {
  $('#editor').hidden = true; $('#loginPanel').hidden = false;
  message($('#loginMessage'), text || '');
}
async function initializeEditor() {
  if (loaded) return;
  if (editId) {
    const { books } = await api(endpoint);
    currentBook = books.find(b => b._id === editId);
    if (!currentBook) throw new Error('This book could not be found. Return to the collection and choose a book.');
    $('#pageTitle').textContent = 'A little revision.';
    $('#pageIntro').textContent = 'Update the details, then save them to your bookshelf.';
    $('#searchPanel').hidden = true;
    $('#saveBtn').textContent = 'Save changes';
    document.title = 'Edit a book · The Bookshelf';
    fill(currentBook);
  } else fill(initialFields());
  loaded = true;
}
async function start() {
  try {
    const session = await api('session');
    if (!session.configured) { message($('#sessionMessage'), 'The shelf is open for browsing. Editing needs a one-time setup by the site owner.'); return; }
    if (!session.authenticated) { $('#sessionMessage').textContent = ''; requireLogin(); return; }
    await initializeEditor(); revealEditor();
  } catch (error) { message($('#sessionMessage'), error.message, 'error'); }
}
$('#loginForm').addEventListener('submit', async event => {
  event.preventDefault(); $('#unlockBtn').disabled = true;
  try {
    await api('session', { method: 'POST', body: { password: $('#password').value } });
    $('#password').value = '';
    await initializeEditor(); revealEditor();
  } catch (error) { message($('#loginMessage'), error.message, 'error'); }
  finally { $('#unlockBtn').disabled = false; }
});
$('#lockBtn').addEventListener('click', async () => {
  if (dirty && !confirm('Lock editing? Your unsaved details will stay in this tab.')) return;
  try { await api('session', { method: 'DELETE' }); requireLogin('Editing is locked.'); }
  catch (error) { message($('#saveMessage'), error.message, 'error'); }
});
$('#manualBtn').addEventListener('click', () => { $('#bookPanel').scrollIntoView({ block: 'start' }); $('#title').focus(); });
$('#searchForm').addEventListener('submit', async event => {
  event.preventDefault(); searchController?.abort();
  searchController = new AbortController();
  const controller = searchController;
  $('#searchBtn').disabled = true; $('#searchResults').replaceChildren();
  $('#searchStatus').textContent = 'Looking through the catalog…';
  try {
    const data = await api(`search?q=${encodeURIComponent($('#searchInput').value.trim())}`, { signal: controller.signal });
    if (controller.signal.aborted) return;
    $('#searchStatus').textContent = data.books.length ? `Results from ${data.source}. Choose a book to fill in its details.` : 'No match this time. Try another search, or enter the details below.';
    data.books.forEach(book => {
      const choose = el('button', { type: 'button', text: 'Choose this book' });
      choose.addEventListener('click', () => {
        if (dirty && !confirm('Replace the current book details with this search result?')) return;
        fill({ ...book, year_read: waiting ? '' : form.elements.namedItem('year_read').value || new Date().getFullYear() });
        saveId = crypto.randomUUID(); dirty = true;
        message($('#saveMessage'), 'Details filled in. Check the title and author, then save.');
        $('#bookPanel').scrollIntoView({ block: 'start' }); $('#title').focus();
      });
      $('#searchResults').append(el('article', { className: 'search-result' }, cover(book),
        el('div', { className: 'search-result-info' }, el('h3', { text: book.title }), el('p', { text: `${book.author || 'Author not listed'}${book.published_year ? ` · ${book.published_year}` : ''}` }), choose)));
    });
  } catch (error) {
    if (error.name === 'AbortError') return;
    $('#searchStatus').textContent = error.message;
    if (error.status === 401) requireLogin(error.message);
  } finally { if (searchController === controller) $('#searchBtn').disabled = false; }
});
form.addEventListener('input', () => { dirty = true; });
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (saving) return;
  saving = true; $('#saveBtn').disabled = true; $('#editor').inert = true;
  const body = Object.fromEntries(new FormData(form));
  body._id = editId || saveId;
  if (editId) body.version = currentBook.version;
  message($('#saveMessage'), 'Saving to your bookshelf…');
  try {
    const { book, milestone } = await api(endpoint, { method: editId ? 'PUT' : 'POST', body });
    dirty = false;
    message($('#saveMessage'), editId ? 'Changes saved. ' : waiting ? 'Added to your wait list. ' : 'Added to your bookshelf. ', 'success');
    $('#saveMessage').append(el('a', { href: waiting ? 'waitlist.html' : detailURL(book), text: waiting ? 'View wait list →' : 'View your book →' }));
    if (editId) currentBook = book;
    else {
      form.reset(); fill(initialFields()); saveId = crypto.randomUUID();
      $('#searchResults').replaceChildren(); $('#searchStatus').textContent = ''; $('#searchInput').value = '';
      if (milestone) celebrate(book);
    }
  } catch (error) {
    message($('#saveMessage'), `${error.message} Your details have been kept in this tab.`, 'error');
    if (error.status === 401) requireLogin(error.message);
  } finally { saving = false; $('#saveBtn').disabled = false; $('#editor').inert = false; }
});
window.addEventListener('beforeunload', event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } });
start();

function celebrate(book) {
  const dialog = el('dialog',{className:'party','aria-labelledby':'milestoneTitle'});
  const canvas = el('canvas',{'aria-hidden':'true'});
  const line = el('p',{className:'punch'});
  const bar = el('div',{className:'timer'});
  const close = el('button',{text:'Back to my shelf'});
  const skip = el('button',{text:'Skip to finale',className:'text-button'});
  const card = el('section',{className:'jubilee'},
    el('p',{className:'eyebrow',text:'✦   Rebecca’s Bookshelf   ✦'}),
    el('h2',{id:'milestoneTitle',text:'50 books!'}),
    el('p',{className:'cheer',text:'You did it, Rebecca!'}),
    el('p',{className:'finish',text:'“'+book.title+'” was your 50th read of '+book.year_read+'.'}),
    line,close,skip,bar);
  dialog.append(canvas,card);
  document.body.append(dialog);
  dialog.showModal();
  close.onclick=()=>{ dialog.close(); location.href='index.html'; };
  let raf, start=performance.now(), last=start, phase=-1, nextBurst=0, nextBook=0, nextRain=0;
  const ctx=canvas.getContext('2d'), rand=Math.random, tau=Math.PI*2;
  const colors=['#ffce58','#ff7875','#70f3cc','#fff1ac','#ce9cff','#fc87bd','#79cfff'];
  const pick=()=>colors[Math.floor(rand()*colors.length)];
  let w,h,particles=[];
  function resize(){
    w=innerWidth; h=innerHeight;
    const ratio=Math.min(devicePixelRatio,2);
    canvas.width=w*ratio;canvas.height=h*ratio;ctx.setTransform(ratio,0,0,ratio,0,0);
  }
  resize();window.addEventListener('resize',resize);
  dialog.onclose=()=>{cancelAnimationFrame(raf);window.removeEventListener('resize',resize);dialog.remove()};
  const lines=['The crowd goes wild!','Somewhere, a librarian is cheering.','Just one more chapter, right?','That’s a whole lot of bookmarks.','We’re still celebrating.','Even the books are dancing.','No, the confetti isn’t done yet.','One more round for Rebecca!','FIFTY. WHOLE. BOOKS.','Take a bow, Rebecca!'];
  function finish(){
    line.textContent='Now, about book 51…';
    skip.hidden=false; skip.textContent='Replay celebration';
    skip.onclick=()=>{dialog.close();celebrate(book)};
    bar.hidden=true;
    ctx?.clearRect(0,0,w,h);
  }
  if(!ctx || matchMedia('(prefers-reduced-motion: reduce)').matches){finish();skip.hidden=true;return}
  skip.onclick=()=>{if(phase<9) start=performance.now()-54000};
  function emit(type,x,y,vx,vy,life,size,color=pick()){
    particles.push({type,x,y,vx,vy,life,size,color,age:0,angle:rand()*tau,spin:rand()*8-4});
  }
  function firework(x,y){
    const color=pick(), speed=Math.min(w,h)*(.14+rand()*.18);
    for(let i=0;i<90;i++){
      const a=tau*i/90, v=speed*(i%3?1:.58)*(.85+rand()*.25);
      emit('spark',x,y,Math.cos(a)*v,Math.sin(a)*v,1+rand()*.7,1+rand()*2,i%4?color:'#fff9dc');
    }
  }
  function cannon(){
    for(const side of [-1,1])for(let i=0;i<80;i++)
      emit('paper',side===1?0:w,h*.94,side*w*(.04+rand()*.44),-h*(.64+rand()*.57),5,5+rand()*8);
  }
  function draw(p,dt){
    p.age+=dt;
    const spark=p.type==='spark', paper=p.type==='paper';
    if(spark){p.vx*=Math.exp(-1.5*dt);p.vy+=dt*(85-p.vy*1.5)}
    if(paper){p.vy=Math.min(p.vy+h*.48*dt,h*.25);p.vx*=Math.exp(-dt*.85)}
    p.x+=(p.vx+(spark?0:Math.sin(p.age*3+p.angle)*35))*dt;
    p.y+=p.vy*dt;
    ctx.save();ctx.translate(p.x,p.y);
    ctx.globalAlpha=Math.min(1,(p.life-p.age)*2);
    ctx.fillStyle=ctx.strokeStyle=p.color;
    const s=p.size;
    if(spark){
      ctx.globalCompositeOperation='lighter';ctx.lineWidth=s;ctx.lineCap='round';
      ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(-p.vx*.083,-p.vy*.083);ctx.stroke();
      ctx.fillStyle='white';ctx.fillRect(-1,-1,2,2);
    }else if(paper){
      ctx.rotate(p.angle+p.age*p.spin);ctx.scale(Math.cos(p.age*6+p.angle),1);
      ctx.fillRect(-s/2,-s*.8,s,s*1.6);
    }else if(p.type==='balloon'){
      ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(0,s);ctx.bezierCurveTo(-20,s*2,20,s*3,0,s*4);ctx.stroke();
      ctx.beginPath();ctx.ellipse(0,0,s*.8,s,0,0,tau);ctx.fill();
      ctx.fillStyle='#ffffff99';ctx.beginPath();ctx.ellipse(-s*.35,-s*.4,s*.1,s*.24,.5,0,tau);ctx.fill();
    }else{
      ctx.rotate(Math.sin(p.age*2+p.angle)*.45);
      ctx.fillRect(-s,-s*.6,s*2,s*1.33);
      for(const dir of [-1,1]){
        ctx.scale(dir,1);ctx.fillStyle=dir===1?'#fffbe3':'#f5e2b9';
        ctx.beginPath();ctx.moveTo(0,s*.63);ctx.lineTo(0,-s*.53);ctx.quadraticCurveTo(s*.36,-s*.8,s*.91,-s*.72);ctx.lineTo(s*.91,s*.48);ctx.quadraticCurveTo(s*.38,s*.39,0,s*.63);ctx.fill();
        ctx.fillStyle='#90774788';for(let j=0;j<4;j++)ctx.fillRect(s*.17,s*(-.38+j*.18),s*.58,1);
      }
    }
    ctx.restore();
  }
  function frame(now){
    const t=(now-start)/1000, dt=Math.min(.05,(now-last)/1000);last=now;
    if(t>=60){finish();return}
    const n=Math.floor(t/6);
    if(n!==phase){
      phase=n;line.textContent=lines[n];cannon();
      card.animate([{transform:'scale(.91) rotate(-2deg)'},{transform:'scale(1.035) rotate(1deg)'},{transform:'none'}],{duration:580,easing:'ease-out'});
      dialog.style.setProperty('--glow',['#246e55','#644080','#923c61','#245981','#96602b'][n%5]);
    }
    bar.style.transform='scaleX('+(1-t/60)+')';
    if(t>=nextBurst){
      firework(w*(.08+rand()*.84),h*(.06+rand()*.3));
      if(n===9){skip.hidden=true;firework(rand()*w,h*(.7+rand()*.3));if(t<58)cannon()}
      nextBurst=t+(n===9?.45:.8+rand()*.45);
    }
    if(t>=nextRain){
      for(let i=0;i<(n===9?12:5);i++)emit('paper',rand()*w,-14,rand()*70-35,h*.12,6,5+rand()*6);
      nextRain=t+.055;
    }
    if(t>=nextBook){
      const x=rand()*.22;
      emit(rand()<.5?'balloon':'book',w*(rand()<.5?x:1-x),h+50,0,-h*.17,9,16+rand()*24);
      nextBook=t+(n===9?.18:.58);
    }
    ctx?.clearRect(0,0,w,h);
    particles=particles.filter(p=>p.age+dt<p.life && p.y<h+100);
    for(const p of particles)draw(p,dt);
    raf=requestAnimationFrame(frame);
  }
  raf=requestAnimationFrame(frame);
}
