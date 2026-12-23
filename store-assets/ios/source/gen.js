// Renders the App Store images. Run: node gen.js [image numbers, e.g. 25, or art] [iphone|ipad]   (needs Google Chrome)
const fs=require('fs'),path=require('path'),{execFile}=require('child_process'),os=require('os');
const G=require('../../../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json');
const CHROME='C:/Program Files/Google/Chrome/Application/chrome.exe';
const I=(n,s,c)=>{if(!G[n])throw Error('icon '+n);return `<i style="font-size:${s}px;color:${c}">&#${G[n]};</i>`};
const P='#2563EB',T3='#94A3B8',OK='#10B981',AC='#8B5CF6',WA='#F59E0B';
const av=(n,s=52)=>`<span class="av" style="width:${s}px;height:${s}px;font-size:${s>45?18:s>35?14:12}px">${n.split(' ').map(x=>x[0]).join('')}</span>`;
const search=(t,f)=>`<div class="row" style="gap:8px"><div class="search">${I('search-outline',20,T3)}<span>${t}</span></div>${f?`<div class="filt">${I('options-outline',22,P)}</div>`:''}</div>`;
const header=t=>`<div class="hdr">${I('arrow-back',24,'#0F172A')}<b>${t}</b></div>`;
const tabs=(a,b,ia,ib)=>`<div class="tabs"><span class="on">${ia?I(ia,18,'#fff'):''}${a}</span><span>${ib?I(ib,18,'#64748B'):''}${b}</span></div>`;

const members=[
['Meera Trivedi','Trivedi Interiors','Ahmedabad, Gujarat','Home and office interiors, modular kitchens and turnkey renovation.'],
['Rohan Shukla','Shukla Tax Advisors','Vadodara, Gujarat','GST filing, company registration and audit support for small firms.'],
['Kavya Pandya','Pandya Print House','Ahmedabad, Gujarat','Packaging, brochures and event branding with quick delivery.'],
['Harsh Bhatt','Bhatt Solar Systems','Rajkot, Gujarat','Rooftop solar design and installation for homes and factories.'],
['Isha Dave','Dave Digital Studio','Surat, Gujarat','Websites, product photos and social media for local brands.'],
['Nirav Joshi','Joshi Logistics','Ahmedabad, Gujarat','Part-load and full-truck transport across western India.'],
['Aditi Vyas','Vyas Catering','Gandhinagar, Gujarat','Pure vegetarian catering for weddings and corporate events.'],
['Dhruv Acharya','Acharya Realty','Vadodara, Gujarat','Commercial leasing, plots and property management.'],
['Pooja Raval','Raval Diagnostics','Surat, Gujarat','Health check-ups for families and company teams.']];
const network=()=>`<div style="padding:20px 20px 16px">${search('Search by business name...',1)}</div><div class="px"><div class="s14" style="color:#64748B;margin:8px 0 16px">${members.length} Members</div>${members.map((m,i)=>`<div class="card mem${i==1?' pop':''}"><div class="row">${av(m[0])}<div class="f" style="margin:0 8px 0 16px"><b class="b16">${m[0]}</b><div class="s14" style="color:${P};margin-top:4px">${m[1]}</div><div class="row s12" style="color:${T3};margin-top:4px;gap:4px">${I('location-outline',13,T3)}${m[2]}</div></div>${I('chevron-forward',20,T3)}</div><div class="s14" style="color:#64748B;margin-top:12px">${m[3]}</div></div>`).join('')}</div>`;

const asks=[
['Office interior designer','Interiors & Architecture','Gajanand Chapter','Need a designer for a 1,200 sq ft office in Ahmedabad. Work should start next month.','Nirav Joshi','Joshi Logistics','2h ago'],
['Rooftop solar installer','Energy','Neelkanth Chapter','Looking for a 25 kW solar setup for our printing unit, including paperwork.','Kavya Pandya','Pandya Print House','5h ago'],
['Corporate caterer','Food & Catering','Kedar Chapter','Vegetarian lunch for 80 guests at a client meet in Vadodara.','Rohan Shukla','Shukla Tax Advisors','1d ago'],
['Product photographer','Media & Marketing','Krushna Chapter','Catalogue photos for 40 new products, with a plain white background.','Harsh Bhatt','Bhatt Solar Systems','2d ago']];
const dd=(l,ic,v)=>`<div class="s12" style="font-weight:500;color:#64748B;margin-bottom:4px">${l}</div><div class="dd">${I(ic,18,T3)}<span class="f">${v}</span>${I('chevron-down',18,T3)}</div>`;
const ask=()=>`<div class="askbox"><div class="row" style="justify-content:space-between;margin-bottom:12px"><b class="h4">Ask Board</b><span class="put">${I('add-circle-outline',16,'#fff')}Put My Ask</span></div>${search('Search asks by service or category...')}<div style="margin:12px 0 16px">${dd('Category','pricetag-outline','All categories')}<div style="height:32px"></div>${dd('Chapter','people-outline','All chapters')}</div>${asks.map((a,i)=>`<div class="card askc${i==0?' pop':''}"><div class="row" style="justify-content:space-between;margin-bottom:12px"><span class="svc">${I('briefcase-outline',14,P)}${a[0]}</span><span class="s12" style="color:${T3}">${a[6]}</span></div><div class="row s12 mt">${I('pricetag-outline',12,T3)}${a[1]}</div><div class="row s12 mt">${I('people-outline',12,T3)}${a[2]}</div><div style="font-size:14px;line-height:22px;margin-bottom:16px">${a[3]}</div><div class="asker">${av(a[4],32)}<div class="f"><div class="s12" style="font-weight:500">${a[4]}</div><div class="s12" style="color:#64748B">${a[5]}</div></div>${I('ellipsis-horizontal',18,T3)}</div><div class="row" style="gap:8px"><span class="ab" style="background:${P};color:#fff">${I('hand-right-outline',14,'#fff')}Give Referral</span><span class="ab" style="border:1px solid ${P};color:${P}">${I('calendar-outline',14,P)}Schedule B2B</span><span class="ib">${I('call-outline',18,OK)}</span><span class="ib">${I('logo-whatsapp',18,'#25D366')}</span></div></div>`).join('')}</div>`;

const ST={c:['Completed',OK],k:['Contacted','#3B82F6'],p:['Pending',WA]};
const refs=[
['Meera Trivedi',0,'c','New clinic in Satellite needs full interior work and signage.','Dr. Sample Patel','₹4,50,000'],
['Harsh Bhatt',1,'k','Cold storage owner wants a quote for a 60 kW rooftop system.','Kiran Mehta','₹0'],
['Rohan Shukla',0,'p','Two partners need help registering a private limited company.','Ankit Desai','₹0'],
['Aditi Vyas',1,'c','Annual day lunch for 150 staff at a school in Gandhinagar.','Ritu Nair','₹1,20,000'],
['Isha Dave',0,'k','Clothing store wants a website before the festive season.','Manish Shah','₹0'],
['Nirav Joshi',1,'c','Monthly furniture deliveries from Ahmedabad to Pune.','Leena Rao','₹2,75,000'],
['Dhruv Acharya',0,'p','Family looking for a small commercial plot near the ring road.','Sanjay Kapoor','₹0'],
['Pooja Raval',1,'c','Health check-ups for a 45-person software team.','Neha Iyer','₹90,000']];
refs[0][4]='Vikram Patel';
const referrals=()=>`${header('Referrals')}<div class="px" style="margin-bottom:12px"><span class="btn sm">${I('add-circle-outline',18,'#fff')}Give Direct Referral</span></div>${tabs('Given','Received','arrow-up-circle-outline','arrow-down-circle-outline')}<div class="px">${refs.map((r,i)=>{const s=ST[r[2]],c=r[1]?'#7C3AED':P;return `<div class="card askc${i==0?' pop':''}"><div class="row" style="justify-content:space-between;margin-bottom:12px"><div><div class="s12" style="color:${T3}">To</div><b class="b16">${r[0]}</b></div><div class="row" style="gap:4px"><span class="tb" style="background:${c}18;color:${c}">${I(r[1]?'flash-outline':'bulb-outline',11,c)}${r[1]?'Direct':'Ask'}</span><span class="sb" style="background:${s[1]}20;color:${s[1]}"><u style="background:${s[1]}"></u>${s[0]}</span></div></div><div class="s14" style="color:#64748B;margin-bottom:12px">${r[3]}</div><div class="contact">${I('person-outline',14,T3)}${r[4]}</div><div class="row" style="justify-content:space-between"><span class="row s14" style="gap:4px;color:${OK};font-weight:500">${I('cash-outline',16,OK)}${r[5]}</span><span class="row s12" style="color:${P};font-weight:500">View details${I('chevron-forward',14,P)}</span></div></div>`}).join('')}</div>`;

const field=(ic,v)=>`<div class="fld">${I(ic,20,P)}<span>${v}</span></div>`;
const sec=(t,b,p)=>`<div class="px sec${p?' '+p:''}"><b class="h4">${t}</b>${b}</div>`;
const meeting=()=>`${header('Schedule B2B')}${sec('Select Member',`<div class="fld" style="gap:8px">${I('search-outline',18,T3)}<span class="f">Meera Trivedi</span>${I('close-circle',20,T3)}</div><div class="chipm pop">${av('Meera Trivedi',32)}<b class="s14">Meera Trivedi</b><span class="s12 f" style="color:#64748B">Trivedi Interiors</span>${I('close-circle',18,'#64748B')}</div>`)}${sec('Date',field('calendar-outline','2027-01-14'))}${sec('Time',field('time-outline','10:30'))}${sec('Message',`<div class="fld" style="align-items:flex-start;padding-top:14px;height:120px">${I('chatbubble-ellipses-outline',20,T3)}<span class="f" style="line-height:24px;padding-right:16px">Let us meet at your studio and go over the office project. I will bring the floor plan.</span></div>`)}<div class="px"><span class="btn full">${I('send-outline',20,'#fff')}Send Invite</span></div>`;

const TY={m:['Meeting','people-outline','#3B82F6'],e:['Event','calendar-outline',AC],w:['Webinar','videocam-outline',OK],t:['Training','school-outline',WA]};
const AT={a:['Attending',OK,'#fff'],s:['Substitute',WA,'#78350f'],n:['Not attending','#EF4444','#fff']};
const evs=[
[8,'Jan','m','a','Weekly Chapter Meeting','07:30 AM','Hotel Banquet, Ahmedabad'],
[14,'Jan','e','a','Business Expo 2027','10:00 AM','Exhibition Hall, Gandhinagar'],
[19,'Jan','t','s','Referral Skills Workshop','05:00 PM','Community Hall, Vadodara'],
[22,'Jan','m','a','Weekly Chapter Meeting','07:30 AM','Hotel Banquet, Ahmedabad'],
[27,'Jan','w','a','GST Updates for Owners','06:30 PM','Online'],
[2,'Feb','e','a','Founders Breakfast','08:00 AM','Riverside Cafe, Surat'],
[5,'Feb','m','a','Weekly Chapter Meeting','07:30 AM','Hotel Banquet, Ahmedabad'],
[11,'Feb','t','n','Presentation Practice','04:00 PM','Chapter Office, Rajkot'],
[18,'Feb','e','a','Joint Chapter Meet','09:30 AM','Town Hall, Ahmedabad'],
[24,'Feb','w','s','Digital Marketing Basics','06:00 PM','Online']];
const events=()=>`${header('Events')}${tabs('Upcoming','Past')}<div class="px">${evs.map((e,i)=>{const t=TY[e[2]],a=AT[e[3]];return `<div class="card ev${i==1?' pop':''}"><div class="ds" style="background:${t[2]}"><b>${e[0]}</b><span>${e[1]}</span></div><div class="f" style="padding:16px"><div class="row" style="justify-content:space-between;margin-bottom:8px"><span class="bd" style="background:${t[2]}18;color:${t[2]}">${I(t[1],12,t[2])}${t[0]}</span><span class="bd" style="background:${a[1]};color:${a[2]}">${a[0]}</span></div><b class="b16">${e[4]}</b><div class="row s12" style="color:${T3};gap:4px;margin-top:8px">${I('time-outline',14,T3)}${e[5]}<span style="width:8px"></span>${I('location-outline',14,T3)}${e[6]}</div></div></div>`}).join('')}</div>`;

// bg, headline colour, bar colour, headline, screen
const NAVY='#20205A',RED='#C9140F',PAPER='#F4F1EC';
const panels=[
['find-members',PAPER,NAVY,RED,'Meet the businesses<br>in your community',network],
['ask-board',NAVY,'#fff','#F0412F','Ask for what your<br>business needs',ask],
['referrals',RED,'#fff','#FFD9C7','Give referrals and<br>follow every one',referrals],
['meetings',PAPER,NAVY,RED,'Set up B2B meetings<br>with members',meeting],
['events',NAVY,'#fff','#F0412F','Keep up with<br>chapter events',events]];
const dev={iphone:{W:1320,H:2868,pt:440,sw:1080,top:660,bar:190,h1:122,b:26,r:150,pop:1.12},
           ipad:{W:2064,H:2752,pt:1032,sw:1660,top:640,bar:170,h1:136,b:36,r:84,pop:1.06}};
function html(k,i){const d=dev[k],[,bg,fg,line,h,scr]=panels[i],z=d.sw/d.pt,last=i==panels.length-1,w=d.W;
// The bar is the headline stroke from the logo: one line across all five images, ending in its curl.
const y=d.bar,R=k=='ipad'?120:105,cx=w-R*2.0;
const bar=last?`M-20 ${y}H${cx-R} V${y+210} a${R} ${R} 0 1 0 ${R} ${-R} a${R*.62} ${R*.62} 0 0 0 ${-R*.55} ${R*.75} a${R*.38} ${R*.38} 0 0 0 ${R*.62} ${R*.1}`:`M${i?-20:96} ${y}H${w+20}`;
const cap=i?'':`<rect x="70" y="${y-34}" width="30" height="68" rx="9" fill="${line}"/><rect x="48" y="${y-19}" width="11" height="38" rx="5" fill="${line}"/>`;
return `<!doctype html><meta charset=utf8><style>
@font-face{font-family:Ion;src:url(Ionicons.ttf)}
*{box-sizing:border-box;margin:0}body{width:${w}px;height:${d.H}px;overflow:hidden;background:${bg};position:relative;font-family:"Segoe UI Variable Text","Segoe UI",sans-serif;color:#0F172A}
h1{position:absolute;left:96px;top:${y+62}px;font:600 ${d.h1}px/1.1 Bahnschrift;letter-spacing:-.02em;color:${fg};white-space:nowrap}
svg.l{position:absolute;inset:0}i{font-family:Ion;font-style:normal;line-height:1;display:inline-block;flex:none}
.dev{position:absolute;left:${(w-d.sw)/2-d.b}px;top:${d.top}px;width:${d.sw+2*d.b}px;height:${d.H}px;background:#0B0B10;border-radius:${d.r}px ${d.r}px 0 0;padding:${d.b}px ${d.b}px 0;box-shadow:0 0 0 3px #55555f,0 30px 90px #0006}
.scr{height:100%;overflow:hidden;background:#F8FAFC;border-radius:${d.r-d.b}px ${d.r-d.b}px 0 0}
.z{width:${d.pt}px;zoom:${z}}
.sb0{display:flex;justify-content:space-between;align-items:center;font-weight:600;position:relative;${k=='iphone'?'height:62px;padding:8px 34px 0 50px;font-size:17px':'height:32px;padding:4px 20px 0;font-size:13px'}}
.isl{position:absolute;left:50%;top:14px;width:124px;height:36px;margin-left:-62px;border-radius:18px;background:#000}
.row{display:flex;align-items:center}.f{flex:1;min-width:0}.px{padding:0 20px}
.s12{font-size:12px;line-height:16px}.s14{font-size:14px;line-height:20px}.b16{font-size:16px;line-height:24px;font-weight:600;display:block}.h4{font-size:18px;line-height:24px;font-weight:600}
.av{border-radius:50%;background:#DBEAFE;color:${P};font-weight:600;display:flex;align-items:center;justify-content:center;flex:none}
.search{flex:1;display:flex;align-items:center;gap:12px;height:50px;border:1px solid #E2E8F0;background:#F1F5F9;border-radius:12px;padding-left:16px;font-size:16px;color:${T3};white-space:nowrap;overflow:hidden}
.filt{width:48px;height:48px;border-radius:12px;background:#DBEAFE;display:flex;align-items:center;justify-content:center}
.card{background:#fff;border:1px solid #F1F5F9;border-radius:16px;box-shadow:0 1px 3px #0000000a}
.mem{padding:20px;margin-bottom:32px}.askc{padding:20px;margin-bottom:16px;box-shadow:0 4px 8px #00000012}
.hdr{display:flex;align-items:center;gap:16px;padding:16px 24px 12px;margin-bottom:8px;font-size:20px;line-height:28px;min-height:60px}.hdr b{font-weight:600}
.tabs{display:flex;margin:0 20px 20px;padding:4px;background:#F1F5F9;border-radius:12px;font-size:14px;font-weight:500;color:#64748B}.tabs span{flex:1;display:flex;gap:4px;align-items:center;justify-content:center;height:44px;border-radius:8px}.tabs .on{background:${P};color:#fff}
.askbox{background:#fff;border:1px solid #E2E8F0;border-radius:16px;padding:20px;margin:8px 20px}
.put{display:flex;gap:4px;align-items:center;background:${P};color:#fff;border-radius:99px;padding:8px 12px;font-size:12px;font-weight:500}
.dd{display:flex;align-items:center;gap:8px;height:46px;border:1.5px solid #E2E8F0;background:#F1F5F9;border-radius:12px;padding:0 12px;font-size:16px;color:${T3}}
.svc{display:flex;gap:4px;align-items:center;background:#DBEAFE;color:${P};border-radius:8px;padding:4px 8px;font-size:12px;line-height:16px;font-weight:500}.mt{color:${T3};gap:4px;margin-bottom:8px}
.asker{display:flex;align-items:center;gap:12px;border-top:1px solid #F1F5F9;padding-top:12px;margin-bottom:16px}
.ab{display:flex;gap:4px;align-items:center;border:1px solid transparent;border-radius:8px;padding:8px 12px;font-size:12px;line-height:16px;font-weight:600;white-space:nowrap}.ib{width:36px;height:36px;border-radius:8px;background:#F1F5F9;display:flex;align-items:center;justify-content:center}
.btn{display:inline-flex;gap:8px;align-items:center;justify-content:center;background:${P};color:#fff;font-weight:600;border-radius:8px;padding:8px 16px;font-size:14px}.btn.full{width:100%;height:48px;border-radius:12px;font-size:16px;margin-top:24px}
.tb,.sb{display:flex;align-items:center;gap:3px;border-radius:8px;padding:2px 4px;font-size:11px;font-weight:600}.sb{border-radius:99px;padding:4px 8px;font-size:12px;font-weight:500;gap:4px}.sb u{width:8px;height:8px;border-radius:50%}
.contact{display:flex;gap:6px;align-items:center;background:#F1F5F9;border-radius:8px;padding:8px;font-size:12px;color:#64748B;margin-bottom:12px}
.sec{margin-bottom:28px}.sec>b{display:block;margin-bottom:16px}.fld{display:flex;align-items:center;gap:8px;min-height:52px;background:#F1F5F9;border:1.5px solid #E2E8F0;border-radius:12px;padding:0 16px;font-size:16px}
.chipm{display:flex;align-items:center;gap:8px;background:#DBEAFE;border-radius:12px;padding:10px 12px;margin-top:10px}.chipm b{font-weight:600}
.ev{display:flex;overflow:hidden;margin-bottom:28px}.ds{width:60px;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center}.ds b{font-size:24px;line-height:32px;font-weight:600}.ds span{font-size:12px;font-weight:500;text-transform:uppercase;opacity:.85}
.bd{display:flex;gap:4px;align-items:center;border-radius:4px;padding:2px 8px;font-size:12px;line-height:16px;font-weight:600}
.lift{position:absolute;transform-origin:center;box-shadow:0 10px 34px #0f172a55!important;margin:0!important}
</style><body><svg class=l width=${w} height=${d.H}><path d="${bar}" fill="none" stroke="${line}" stroke-width="24" stroke-linecap="round" stroke-linejoin="round"/>${cap}</svg><h1>${h}</h1>
<div class=dev><div class=scr><div class=z><div class=sb0>${k=='iphone'?'<div class=isl></div>':''}<span>9:41</span><span class=row style="gap:5px">${k=='iphone'?I('cellular',17,'#0F172A'):''}${I('wifi',17,'#0F172A')}${I('battery-full',24,'#0F172A')}</span></div>${scr()}</div></div></div>
<script>document.fonts.ready.then(()=>{const e=document.querySelector('.pop');const r=e.getBoundingClientRect();const c=e.cloneNode(true);c.classList.add('lift');e.style.visibility='hidden';
const o=document.createElement('div');o.style.cssText='position:absolute;left:'+r.left+'px;top:'+r.top+'px;transform:scale(${i==1?1.05:d.pop});transform-origin:center;width:'+r.width+'px;height:'+r.height+'px';
c.style.zoom=${z};c.style.width=(r.width/${z})+'px';o.append(c);document.body.append(o)})</script>`}
// Header and search results art: trades hang from the logo's bar like a toran. safe = Apple's centred safe area.
const art={header:{W:3840,H:1646,bg:NAVY,line:'#F0412F',fg:'#fff',tag:PAPER,ic:NAVY,y:530,fs:218,t:'Your community<br>means business',safe:[1097,493,1646,661]},
           search:{W:3840,H:2560,bg:RED,line:PAPER,fg:'#fff',tag:PAPER,ic:RED,y:830,fs:280,t:'Find business in<br>your community',safe:[836,765,2168,1030]}};
const TR=[['storefront',330,250],['sunny',640,520],['restaurant',950,190]],TR2=[['camera',2890,190],['medkit',3200,520],['construct',3510,250]];
function artHtml(k){const a=art[k],m=k=='search'?1.5:1,sz=k=='search'?290:250;
const tags=[...TR,...TR2].filter(t=>k=='header'||(t[1]<700||t[1]>3100)).map(([n,x,l])=>{const y=a.y+l*m;return `<b class=s style="left:${x-5}px;top:${a.y}px;height:${l*m+30}px"></b><div class=t style="left:${x-sz/2}px;top:${y}px"><u></u>${I(n,sz*.52,a.ic)}</div>`}).join('');
return `<!doctype html><meta charset=utf8><style>@font-face{font-family:Ion;src:url(Ionicons.ttf)}*{box-sizing:border-box;margin:0}body{width:${a.W}px;height:${a.H}px;overflow:hidden;background:${a.bg};position:relative}
i{font-family:Ion;font-style:normal;line-height:1}.bar{position:absolute;left:120px;right:120px;top:${a.y-22}px;height:44px;background:${a.line}}.c{position:absolute;background:${a.line};border-radius:16px}
h1{position:absolute;left:0;right:0;top:${a.y+62}px;text-align:center;font:600 ${a.fs}px/1.12 Bahnschrift;letter-spacing:-.02em;color:${a.fg}}
.s{position:absolute;width:10px;background:${a.line}}.t{position:absolute;width:${sz}px;height:${sz*1.16}px;padding-top:${sz*.12}px;background:${a.tag};border-radius:${sz*.16}px;display:flex;align-items:center;justify-content:center}.t u{position:absolute;top:${sz*.07}px;left:50%;width:36px;height:36px;margin-left:-18px;border-radius:50%;background:${a.bg}}</style>
<div class=bar></div>${[[90,58,124],[60,20,70],[a.W-148,58,124],[a.W-80,20,70]].map(c=>`<div class=c style="left:${c[0]}px;width:${c[1]}px;height:${c[2]}px;top:${a.y-c[2]/2}px"></div>`).join('')}${tags}<h1>${a.t}</h1>`}
// Chrome sometimes hangs after writing the image, so stop it (by its own pid) once the PNG is complete.
const run=(a,png)=>new Promise((ok,no)=>{fs.rmSync(png,{force:true});const c=execFile(CHROME,a,()=>{});const t0=Date.now();
const t=setInterval(()=>{const b=fs.existsSync(png)&&fs.readFileSync(png);const done=b&&b.length>12&&b.subarray(-8,-4).toString()=='IEND';
if(done||Date.now()-t0>60000){clearInterval(t);execFile('taskkill',['/PID',String(c.pid),'/T','/F'],()=>done?ok():no(Error('no image '+png)))}},300)});
(async()=>{const jobs=[];for(const k in dev)panels.forEach((p,i)=>{if((!process.argv[2]||process.argv[2].includes(i+1))&&(!process.argv[3]||process.argv[3]==k))jobs.push([k,i])});
for(const k in art)if(!process.argv[2]||process.argv[2]=='art')jobs.push([k]);
const one=async([k,i])=>{const d=dev[k]||art[k],n=art[k]?`product-page-${k}`:`${k}-${i+1}-${panels[i][0]}`,f=path.resolve(`_${n}.html`),out=path.resolve('..',art[k]?'header-and-search':k=='iphone'?'iphone-6.9':'ipad-13');fs.mkdirSync(out,{recursive:true});fs.writeFileSync(f,art[k]?artHtml(k):html(k,i));
const prof=fs.mkdtempSync(path.join(os.tmpdir(),'shot-'));
await run(['--headless=new','--no-first-run','--disable-gpu','--hide-scrollbars','--allow-file-access-from-files','--force-device-scale-factor=1',`--user-data-dir=${prof}`,`--window-size=${d.W},${d.H}`,'--virtual-time-budget=3000',`--screenshot=${path.join(out,n+'.png')}`,'file:///'+f.replace(/\\/g,'/')],path.join(out,n+'.png'));
fs.unlinkSync(f);try{fs.rmSync(prof,{recursive:true,force:true,maxRetries:5,retryDelay:200})}catch{};console.log(n)};
const w=async()=>{while(jobs.length)await one(jobs.shift())};await w();process.exit(0)})().catch(e=>{console.error(e);process.exit(1)});
