/* Not So Weekly Shorts. Built from tas-studio/ - edit the source, not this file. */
(()=>{var we=globalThis,hs=1,ms=2,ps=4,ds=8,bs=16,Bt=2**19,zt=class{I;id=1;tick=0;#t={up:!1,right:!1,down:!1,left:!1,reset:!1,rocket:0};#s=0;#e=new Uint8Array(0);#r=null;#i=null;#a=0;#u=0;#n=0;#o=new Int32Array(4096);#c=new Int32Array(0);#l=0;#f=[];fullRestores=0;#m=!1;constructor(e){if(this.I=e,!we.__tasPhysics?.tas_mb)throw new Error("The physics has no page marks");let r=e.module.ccall("malloc","number",["number"],[Bt+8]);if(!r)throw new Error("No memory for the page marks");this.#s=r+3&-4}get heap(){return this.I.module.HEAPU8}get bytes(){return this.heap.length}make(e){let t=we.__tasPhysics;t.tas_mb.value=16,t.tas_sh.value=31,this.#m&&this.#h(),this.I.create(this.id,e.mountain,e.offset,e.track,e.start),this.#m=!0,this.#t.up=this.#t.right=this.#t.down=this.#t.left=this.#t.reset=!1,this.heap.fill(0,this.#s,this.#s+Bt),this.#e=this.heap.slice(),this.#c=new Int32Array(Bt),this.#l=0,this.#r=null,this.#f=[],this.#i=we.TM?.fxSave?.(this.id)??null,this.#a=this.I.royale?.get(this.id)?.passed??0,this.#u=t.tas_sp.value,this.#n=we.__tasJs??0,t.tas_mb.value=this.#s,t.tas_sh.value=12,this.tick=0}#h(){this.I.module.ccall("deleteCarModel","void",["number"],[this.id]),we.TM?.prepareCar?.(this.id,new Float32Array(0),{x:0,y:0,z:0},{forEachPart(){}},()=>({forEach(){}})),this.#m=!1}step(e){let t=this.#t;return t.up=(e&hs)!==0,t.left=(e&ms)!==0,t.down=(e&ps)!==0,t.right=(e&ds)!==0,t.reset=(e&bs)!==0,this.tick++,this.I.step(this,t)}#d(e){let t=this.heap,r=t.length>>>12,s=new Int32Array(t.buffer,this.#s,r+3>>2),a=this.#c,o=this.#l;for(let l=0;l<s.length;l++){let i=s[l];if(i!==0){s[l]=0;for(let u=0;u<4;u++){if((i>>>u*8&255)===0)continue;let c=l*4+u;a[c]!==o&&(a[c]=o,e===this.#o.length&&this.#b(),this.#o[e++]=c)}}}return e}#b(){let e=new Int32Array(this.#o.length*2);e.set(this.#o),this.#o=e}#p(e,t){let r=this.#c,s=this.#l;for(let a=0;a<e.length;a++){let o=e[a];r[o]!==s&&(r[o]=s,t===this.#o.length&&this.#b(),this.#o[t++]=o)}return t}#y(){return(we.__tasJs??0)!==this.#n||we.__tasPhysics.tas_sp.value!==this.#u}save(){if(this.#y())return null;this.#l++;let e=this.#d(0);this.#r&&(e=this.#p(this.#r.pages,e));let t=this.heap,r=this.#o.slice(0,e),s=e<<12,a=null;for(let i=0;i<this.#f.length;i++)if(this.#f[i].length>=s&&this.#f[i].length<=s*2+65536){a=this.#f.splice(i,1)[0];break}a??=new Uint8Array(s+131072);let o=new Int32Array(t.length>>>12);for(let i=0;i<e;i++){let u=r[i]<<12;a.set(t.subarray(u,u+4096),i<<12),o[r[i]]=i+1}let l={tick:this.tick,pages:r,data:a,where:o,fx:we.TM?.fxSave?.(this.id)??null,royale:this.I.royale?.get(this.id)?.passed??0};return this.#r=l,l}free(e){!e||e===this.#r||this.#f.length>48||this.#f.push(e.data)}restore(e,t=!1){let r=this.heap,s=this.#e;if(t||this.#y()){if(this.fullRestores++,we.__tasPhysics.tas_sp.value=this.#u,this.#n=we.__tasJs??0,r.set(s),r.length>s.length&&r.fill(0,s.length),e)for(let l=0;l<e.pages.length;l++)r.set(e.data.subarray(l<<12,l+1<<12),e.pages[l]<<12)}else{this.#l++;let l=this.#d(0),i=this.#r;i!==e&&(i&&(l=this.#p(i.pages,l)),e&&(l=this.#p(e.pages,l)));let u=this.#o;for(let c=0;c<l;c++){let f=u[c],h=f<<12,m=e?e.where[f]|0:0;m>0?r.set(e.data.subarray(m-1<<12,m<<12),h):h<s.length?r.set(s.subarray(h,h+4096),h):r.fill(0,h,h+4096)}}this.#r=e,this.tick=e?e.tick:0;let a=e?e.fx:this.#i;a!=null&&we.TM?.fxLoad?.(this.id,a);let o=this.I.royale?.get(this.id);o&&(o.passed=e?e.royale:this.#a)}fx(){let e=we.TM?.__tas?.()??null,t=e?.cars.get(this.id);return e&&t?.active?{tables:e,car:t,state:we.TM.fxSave(this.id)}:null}get closed(){return we.TM!=null&&!we.TM.__tas}carPointer(){return this.I.carPointer(this.id)}wrong(e){let t=new Int32Array(this.heap.buffer),r=new Int32Array(this.#e.buffer),s=[],a=4096/4,o=this.#s>>>12,l=this.#s+Bt>>>12;for(let i=0;i<t.length/a;i++){if(i>=o&&i<=l)continue;let u=e?e.where[i]|0:0,c=u?new Int32Array(e.data.buffer,e.data.byteOffset+(u-1)*4096,a):null;for(let f=0;f<a;f++){let h=c?c[f]:i*a<r.length?r[i*a+f]:0;if(t[i*a+f]!==h){s.push(i);break}}}return s}};function At(n){let e=n|0,t=-1640531527,r=608135816,s=1,a=()=>{let o=(e+t|0)+s|0;return s=s+1|0,e=t^t>>>9,t=r+(r<<3)|0,r=(r<<21|r>>>11)+o|0,(o>>>0)/4294967296};for(let o=0;o<12;o++)a();return a}var Ce=(n,e,t)=>e+(n()*(t-e+1)|0);var ot=["swap","insert","shift","slide","flip","mix","drop"];function ys(n,e,t){if(!n)return t>e?[[e,t]]:[];let r=n.map(([a,o])=>[__tasMath.max(e,a),__tasMath.min(t,o)]).filter(([a,o])=>o>a).sort((a,o)=>a[0]-o[0]),s=[];for(let a of r){let o=s[s.length-1];o&&a[0]<=o[1]?o[1]=__tasMath.max(o[1],a[1]):s.push(a)}return s}var Dt=class{from;to;spec;#t;#s;#e=new Map;#r=[];tried=new Float64Array(ot.length);won=new Float64Array(ot.length);used=0;constructor(e,t,r){this.spec=e,this.from=t,this.to=r,this.#t=e.combos.map(o=>ys(o.only,t,r)),this.#s=this.#t.map(o=>o.reduce((l,[i,u])=>l+u-i,0)),e.combos.forEach((o,l)=>this.#e.set(o.keys,l));let s=0,a=31;for(let o of e.combos)s|=o.keys,a&=o.keys;for(let o=1;o<32;o<<=1)s&o&&!(a&o)&&this.#r.push(o)}#i(e,t){let r=this.spec.weight,s=0,a=ot.map((l,i)=>{let u=__tasMath.max(0,r[l]||0);return l==="mix"&&!t&&(u=0),this.spec.learn&&(u*=.15+(this.won[i]+1)/(this.tried[i]+40)*40),s+=u,u}),o=e()*s;for(let l=0;l<a.length;l++)if((o-=a[l])<0)return l;return-1}#a(e,[t,r]){let s=__tasMath.max(1,t),a=__tasMath.max(s,r);return __tasMath.min(a,__tasMath.floor(s*__tasMath.exp(e()*__tasMath.log((a+1)/s))))}#u(e,t,r){for(let[s,a]of this.#t[e])if(t>=s&&r<=a)return!0;return!1}#n(e,t,r,s){let a=-1;for(let o=t;o<r;o++)e[o]!==s&&(a<0&&(a=o),e[o]=s);return a}#o(e,t){let r=t,s=t+1;for(;r>this.from&&e[r-1]===e[t];)r--;for(;s<this.to&&e[s]===e[t];)s++;return[r,s]}try(e,t,r){this.used=0;let s=-1;for(let a=Ce(t,__tasMath.max(1,this.spec.per[0]),__tasMath.max(1,this.spec.per[1]));a>0;a--)for(let o=0;o<8;o++){let l=this.#i(t,!!r);if(l<0)return s;let i=this.#l(l,e,t,r);if(!(i<0)){this.used|=1<<l,(s<0||i<s)&&(s=i);break}}return s}#c(e,t){let r=0,s=this.spec.combos;for(let o=0;o<s.length;o++)s[o][t]&&this.#s[o]&&r++;let a=__tasMath.floor(e()*r);for(let o=0;o<s.length;o++)if(s[o][t]&&this.#s[o]&&a--===0)return o;return-1}#l(e,t,r,s){let{from:a,to:o,spec:l}=this;switch(ot[e]){case"insert":{let i=this.#c(r,"insert");if(i<0)return-1;let u=this.#a(r,l.insert),c=__tasMath.floor(r()*this.#s[i]);for(let[f,h]of this.#t[i]){if(c>=h-f){c-=h-f;continue}let m=r()<.5,y=m?__tasMath.max(f,f+c+1-u):f+c,d=m?f+c+1:__tasMath.min(h,f+c+u);return this.#n(t,y,d,l.combos[i].keys)}return-1}case"swap":{let[i,u]=this.#o(t,Ce(r,a,o-1)),c=this.#c(r,"swap");if(c<0||l.combos[c].keys===t[i])return-1;let f=-1;for(let[h,m]of this.#t[c]){let y=this.#n(t,__tasMath.max(i,h),__tasMath.min(u,m),l.combos[c].keys);y>=0&&f<0&&(f=y)}return f}case"shift":case"slide":{let i=[];for(let g=__tasMath.max(1,a);g<o;g++)t[g]!==t[g-1]&&i.push(g);if(!i.length)return-1;let u=Ce(r,0,i.length-1),c=i[u],f=this.#a(r,l.shift)*(r()<.5?-1:1),h=(g,A,v)=>{let $=this.#e.get(g);return $!==void 0&&l.combos[$].shift&&this.#u($,A,v)},m=u>0?i[u-1]:a,y=u+1<i.length?i[u+1]:o;if(ot[e]==="shift"){let g=__tasMath.max(m,f<0?c+f:c),A=__tasMath.min(y,f>0?c+f:c),v=t[c-1],$=t[c];return A<=g||!(h(v,g,A)||h($,g,A))?-1:this.#n(t,g,A,f<0?$:v)}if(u+1>=i.length)return-1;let d=y,x=u+2<i.length?i[u+2]:o,p=__tasMath.max(m-c,__tasMath.min(x-d,f));if(!p||!h(t[c],__tasMath.min(c,c+p),__tasMath.max(d,d+p)))return-1;let _=t[c-1],k=t[c],b=t[d];if(p>0)return this.#n(t,d,d+p,k),this.#n(t,c,c+p,_);let w=this.#n(t,c+p,c,k);return this.#n(t,d+p,d,b),w}case"flip":{if(!this.#r.length)return-1;let i=this.#r[Ce(r,0,this.#r.length-1)],u=Ce(r,a,o-1),c=__tasMath.min(o,u+this.#a(r,l.insert)),f=!(t[u]&i),h=-1;for(let m=u;m<c;m++){let y=f?t[m]|i:t[m]&~i;if(y===t[m])continue;let d=this.#e.get(y);d===void 0||!l.combos[d].insert||!this.#u(d,m,m+1)||(t[m]=y,h<0&&(h=m))}return h}case"drop":{let i=[];for(let f=__tasMath.max(1,a);f<o;f++)t[f]!==t[f-1]&&i.push(f);if(i.length&&o<t.length&&t[o]===t[o-1]&&i.pop(),!i.length)return-1;let u=i[Ce(r,0,i.length-1)],c=u+1;for(;c<o&&t[c]===t[u];)c++;return this.#n(t,u,c,r()<.5||c>=t.length?t[u-1]:t[c])}default:{if(!s)return-1;let i=Ce(r,a,o-1),u=__tasMath.min(o,i+1+__tasMath.floor(r()*(o-a))),c=-1;for(let f=i;f<u;f++)t[f]!==s[f]&&(t[f]=s[f],c<0&&(c=f));return c}}}learn(e){for(let t=0;t<ot.length;t++)this.used&1<<t&&(this.tried[t]++,e&&this.won[t]++,this.tried[t]>4e3&&(this.tried[t]/=2,this.won[t]/=2))}};var $e=()=>({c:new Float64Array(3),u:new Float64Array([1,0,0,0,1,0,0,0,1]),h:new Float64Array(3),r:0}),xr=n=>(n.r=__tasMath.sqrt(n.h[0]*n.h[0]+n.h[1]*n.h[1]+n.h[2]*n.h[2]),n);function et(n){let e=$e(),t=__tasMath.PI/180,r=__tasMath.cos(n.turn[0]*t),s=__tasMath.sin(n.turn[0]*t),a=__tasMath.cos(n.turn[1]*t),o=__tasMath.sin(n.turn[1]*t),l=__tasMath.cos(n.turn[2]*t),i=__tasMath.sin(n.turn[2]*t);e.c.set(n.at),e.u.set([r*l+s*o*i,a*i,r*o*i-s*l,s*o*l-r*i,a*l,s*i+r*o*l,s*a,-o,r*a]);for(let u=0;u<3;u++)e.h[u]=__tasMath.max(.01,n.size[u]/2);return xr(e)}function Zr(n,e){let t=$e();for(let r=0;r<3;r++)t.c[r]=(n[r]+e[r])/2,t.h[r]=(e[r]-n[r])/2;return xr(t)}function en(n,e,t){let r=$e();for(let s=0;s<3;s++){r.c[s]=n[s],r.h[s]=t[s];for(let a=0;a<3;a++)r.u[s*3+a]=e[a*3+s]}return xr(r)}var pr=0,dr=.48,br=-.15,yr=.89,wr=.22,gr=1.8,ws=__tasMath.sqrt(yr*yr+wr*wr+gr*gr);function Ke(n,e,t,r,s,a,o,l){let i=l.u;return i[0]=1-2*(s*s+a*a),i[1]=2*(r*s+a*o),i[2]=2*(r*a-s*o),i[3]=2*(r*s-a*o),i[4]=1-2*(r*r+a*a),i[5]=2*(s*a+r*o),i[6]=2*(r*a+s*o),i[7]=2*(s*a-r*o),i[8]=1-2*(r*r+s*s),l.c[0]=n+i[0]*pr+i[3]*dr+i[6]*br,l.c[1]=e+i[1]*pr+i[4]*dr+i[7]*br,l.c[2]=t+i[2]*pr+i[5]*dr+i[8]*br,l.h[0]=yr,l.h[1]=wr,l.h[2]=gr,l.r=ws,l}var it=new Float64Array(9),Fe=new Float64Array(9),Ze=new Float64Array(3);function Ot(n,e){let t=e.c[0]-n.c[0],r=e.c[1]-n.c[1],s=e.c[2]-n.c[2],a=n.r+e.r;if(t*t+r*r+s*s>a*a)return!1;let o=n.u,l=e.u,i=n.h,u=e.h;for(let c=0;c<3;c++){Ze[c]=t*o[c*3]+r*o[c*3+1]+s*o[c*3+2];for(let f=0;f<3;f++){let h=it[c*3+f]=o[c*3]*l[f*3]+o[c*3+1]*l[f*3+1]+o[c*3+2]*l[f*3+2];Fe[c*3+f]=(h<0?-h:h)+23e-17}}for(let c=0;c<3;c++){let f=Ze[c];if((f<0?-f:f)>i[c]+u[0]*Fe[c*3]+u[1]*Fe[c*3+1]+u[2]*Fe[c*3+2])return!1}for(let c=0;c<3;c++){let f=Ze[0]*it[c]+Ze[1]*it[3+c]+Ze[2]*it[6+c];if((f<0?-f:f)>u[c]+i[0]*Fe[c]+i[1]*Fe[3+c]+i[2]*Fe[6+c])return!1}for(let c=0;c<3;c++){let f=(c+1)%3,h=(c+2)%3;for(let m=0;m<3;m++){let y=(m+1)%3,d=(m+2)%3,x=Ze[h]*it[f*3+m]-Ze[f]*it[h*3+m];if((x<0?-x:x)>i[f]*Fe[h*3+m]+i[h]*Fe[f*3+m]+u[y]*Fe[c*3+d]+u[d]*Fe[c*3+y])return!1}}return!0}var lt=new Float64Array(3),vt=new Float64Array(3);function Qr(n,e,t){let r=e[0]-n.c[0],s=e[1]-n.c[1],a=e[2]-n.c[2],o=n.c[0],l=n.c[1],i=n.c[2];for(let u=0;u<3;u++){let c=n.u[u*3],f=n.u[u*3+1],h=n.u[u*3+2],m=n.h[u],y=r*c+s*f+a*h;y=y>m?m:y<-m?-m:y,o+=y*c,l+=y*f,i+=y*h}t[0]=o,t[1]=l,t[2]=i}function ut(n,e){lt.set(n.c);let t=1/0;for(let r=0;r<60;r++){Qr(e,lt,vt),Qr(n,vt,lt);let s=lt[0]-vt[0],a=lt[1]-vt[1],o=lt[2]-vt[2],l=__tasMath.sqrt(s*s+a*a+o*o);if(t-l<1e-6)return l;t=l}return t}var Gt=8,gs=$e();function xs(n,e,t){let r=n[3]*e[3]+n[4]*e[4]+n[5]*e[5]+n[6]*e[6]<0?-1:1,s=n[3]+(e[3]*r-n[3])*t,a=n[4]+(e[4]*r-n[4])*t,o=n[5]+(e[5]*r-n[5])*t,l=n[6]+(e[6]*r-n[6])*t,i=1/__tasMath.sqrt(s*s+a*a+o*o+l*l);return Ke(n[0]+(e[0]-n[0])*t,n[1]+(e[1]-n[1])*t,n[2]+(e[2]-n[2])*t,s*i,a*i,o*i,l*i,gs)}function _r(n,e,t){let r=o=>{let l=xs(n,e,o);for(let i of t)if(Ot(l,i))return!0;return!1};if(r(0))return 0;if(!r(1))return 1;let s=0,a=1;for(let o=0;o<20;o++){let l=(s+a)/2;r(l)?a=l:s=l}return a}var rn={clean:!1,hits:-1,value:-1/0,time:-1,speed:0,distance:-1/0};function nn(n,e){return n.clean!==e.clean?n.clean:n.hits!==e.hits?n.hits>e.hits:n.value!==e.value?n.value>e.value:n.time>=0&&(e.time<0||n.time<e.time)}var Et=$e(),Nt=class{#t;#s;#e;count;#r=0;#i=0;#a=-1;#u=0;#n=new Float64Array(Gt);#o=0;#c;#l=!1;constructor(e,t){this.#e=e.scoring,this.#s=e.noGo.filter(r=>r.on).map(r=>et(r.box)),this.#t=e.goals.filter(r=>r.on&&r.ways.length).map(r=>{let s={cps:[],finish:!1,own:[],all:[]};for(let a of r.ways)if(a.kind==="cp")s.cps.push(a.n),s.all.push(...t.cps[a.n]??[]);else if(a.kind==="finish")s.finish=!0,s.all.push(...t.finish);else{let o=et(a.box);s.own.push(o),s.all.push(o)}return s}),this.count=this.#t.length,this.#c=new Float64Array((t.cps.length+1)*3).fill(-1),this.#f=t}#f;reset(e){this.#r=this.#i=this.#o=0,this.#a=-1,this.#u=0,this.#l=!1,this.#c.fill(-1),this.#n.set(e)}copy(e){this.#r=e.#r,this.#i=e.#i,this.#o=e.#o,this.#a=e.#a,this.#u=e.#u,this.#l=e.#l,this.#n.set(e.#n),this.#c.set(e.#c)}get hits(){return this.#r}step(e,t,r,s,a){let o=this.#n,l=this.#c,i=l.length-3,u=(c,f)=>{let h=_r(o,t,f);l[c]=e,l[c+1]=e-1+h,l[c+2]=o[7]+(t[7]-o[7])*h};for(;this.#o<r&&this.#o*3<i;)u(this.#o*3,this.#f.cps[this.#o]??[]),this.#o++;if(s&&l[i]<0&&u(i,this.#f.finish),Ke(t[0],t[1],t[2],t[3],t[4],t[5],t[6],Et),a){for(let c of this.#s)if(Ot(Et,c)){this.#l=!0;break}}for(;!this.#l&&this.#r<this.count;){let c=this.#t[this.#r],f=1/0,h=0,m=(y,d)=>{y<f&&(f=y,h=d)};for(let y of c.cps)l[y*3]>=this.#i&&l[y*3]>=0&&m(l[y*3+1],l[y*3+2]);c.finish&&l[i]>=this.#i&&l[i]>=0&&m(l[i+1],l[i+2]);for(let y of c.own)if(Ot(Et,y)){tn[0]=y;let d=_r(o,t,tn);m(e-1+d,o[7]+(t[7]-o[7])*d)}if(f===1/0)break;this.#r++,this.#i=e,this.#a=f>this.#a?f:this.#a,this.#u=h}return o.set(t),this.#l||this.#r===this.count&&this.count>0&&(this.#e.when==="arrival"||this.#e.alpha===0)}missing(){if(this.#r>=this.count)return 0;let e=this.#n;Ke(e[0],e[1],e[2],e[3],e[4],e[5],e[6],Et);let t=1/0;for(let r of this.#t[this.#r].all){let s=ut(Et,r);s<t&&(t=s)}return t===1/0?1e6:t}score(e,t){let r=this.#e,s=this.#r===this.count&&this.count>0,a=s&&r.when==="arrival"?this.#u:this.#n[7];r.speed==="raw"&&a<0&&(a=-a);let o=s?(e-this.#a)/1e3*(t/3.6):this.count?-this.missing():0;return{clean:!this.#l,hits:this.#r,value:(1-r.alpha)*o+r.alpha*a,time:this.#r?this.#a:-1,speed:a,distance:o}}},tn=[$e()];var sn=null,an,_s=n=>(sn!==n&&(sn=n,an=new DataView(n.buffer,n.byteOffset,n.byteLength)),an);function Wt(n,e){let t=_s(n),r=n[11],s=r&2?15:12;e[7]=t.getFloat32(7,!0);for(let a=0;a<7;a++)e[a]=t.getFloat32(s+2+a*4,!0);return r|(n[s]|n[s+1]<<8)<<8}var on=`// Better Editor's physics (tm_runtime.js: fxControls, suspension, fxSkip, fxStep), which runs around every tick on its
// tracks. fx.ts fills in the $ names: numbers of whichever version of it the track runs on, read from K.

@group(0) @binding(9) var<storage, read> W: array<u32>;      // surfaces, effect zones and checkpoints by place
@group(0) @binding(10) var<uniform> K: array<vec4f, 512>;

var<private> X: Fx;
var<private> ctl: u32 = 0u;
var<private> gas: bool = false;
// What the tick's wheels did, for fx_step.
var<private> hit_n: array<vec3f, 4>;
var<private> hit_r: array<vec3f, 4>;
var<private> hit_f: vec4f;
var<private> skid: vec4f;
var<private> drive_f: f32;
var<private> wheel_turn: f32;
var<private> w_rest = vec4f(0.12);
var<private> w_press = vec4f(200.0);
var<private> w_relax = vec4f(1.35);
var<private> w_roll: f32 = 0.5;
var<private> reach: f32 = 0.451;

const PI: f32 = 3.14159265;
const C_UP: u32 = 1u; const C_LEFT: u32 = 2u; const C_DOWN: u32 = 4u; const C_RIGHT: u32 = 8u; const C_RESET: u32 = 16u;
const ROAD: i32 = -1;
const T_ROAD: u32 = 9u; const T_AIR: u32 = 10u; const T_WATER: u32 = 11u;
const ICE_NOGRIP: u32 = 9u; const ICE_SLICK: u32 = 10u; const NO_ICE: u32 = 99u;
const KIND_SURFACE: u32 = 1u; const KIND_WALL: u32 = 2u; const KIND_TOP: u32 = 3u; const KIND_MAGNET: u32 = 4u; const KIND_ZONE: u32 = 5u;

fn kf(i: u32) -> f32 { return K[i >> 2u][i & 3u]; }
fn wf(i: u32) -> f32 { return bitcast<f32>(W[i]); }
fn wv(i: u32) -> vec3f { return vec3f(wf(i), wf(i + 1u), wf(i + 2u)); }
fn smooth1(x: f32) -> f32 { let y = clamp(x, 0.0, 1.0); return y * y * (3.0 - 2.0 * y); }
// The game's Math has a sine that is a table of whole degrees with straight lines between: a small turn by it costs a
// little speed. Its other functions are true ones, but the driver's are only good to a few decimals.
fn sine_of(degrees: i32) -> f32 {
  var k = degrees % 360; if (k < 0) { k += 360; }
  let down = k >= 180; if (down) { k -= 180; }
  if (k > 90) { k = 180 - k; }
  let a = f32(select(90 - k, k, k <= 45)) * (PI / 180.0);
  let y = select(small_cos(a), small_sin(a), k <= 45);
  return select(y, -y, down);
}
fn sine_at(degrees: f32, more: i32) -> f32 {
  let i = floor(degrees); let y = sine_of(i32(i) + more);
  return y + (sine_of(i32(i) + more + 1) - y) * (degrees - i);
}
fn sine(x: f32) -> f32 { return sine_at(x * (180.0 / PI), 0); }
fn cosine(x: f32) -> f32 { return sine_at(x * (180.0 / PI), 90); }
fn heading(y: f32, x: f32) -> f32 { // atan2
  let a = abs(y); let b = abs(x);
  if (a == 0.0 && b == 0.0) { return 0.0; }
  var t = 0.0;
  if (a <= b) { t = atan01(a / b); } else { t = PI * 0.5 - atan01(b / a); }
  if (x < 0.0) { t = PI - t; }
  return select(t, -t, y < 0.0);
}
fn sgn(x: f32) -> f32 { return select(select(0.0, -1.0, x < 0.0), 1.0, x > 0.0); }
fn lerp_table(which: u32, x: f32) -> f32 {
  let at = u32(kf($tables + which * 2u)); let n = u32(kf($tables + which * 2u + 1u));
  for (var i = 1u; i < n; i++) {
    let x1 = kf(at + i * 2u);
    if (x < x1) { let x0 = kf(at + i * 2u - 2u); let y0 = kf(at + i * 2u - 1u); return y0 + (kf(at + i * 2u + 1u) - y0) * max(0.0, x - x0) / (x1 - x0); }
  }
  return kf(at + n * 2u - 1u);
}

// The list kept for a cell: where it starts in W and how long it is. Word 0: slots - 1, and the slots start at word 16.
fn cell(kind: u32, x: i32, y: i32, z: i32) -> vec2u {
  let a = (u32(x) & 0xffffu) | (u32(z) << 16u); let b = (u32(y) & 0xffffu) | (kind << 16u);
  var h = ((a * 2654435761u) ^ (b * 2246822519u)); h = (h ^ (h >> 15u)) & W[0];
  for (var i = 0u; i < 64u; i++) {
    let o = 16u + h * 4u;
    if (W[o + 1u] == 0u) { return vec2u(0u); }
    if (W[o] == a && W[o + 1u] == b) { return vec2u(W[o + 2u], W[o + 3u]); }
    h = (h + 1u) & W[0];
  }
  return vec2u(0u);
}

fn near_tri(p: vec3f, a: vec3f, b: vec3f, c: vec3f) -> vec3f {
  let ab = b - a; let ac = c - a; let ap = p - a;
  let d1 = dot(ab, ap); let d2 = dot(ac, ap);
  if (d1 <= 0.0 && d2 <= 0.0) { return a; }
  let bp = p - b; let d3 = dot(ab, bp); let d4 = dot(ac, bp);
  if (d3 >= 0.0 && d4 <= d3) { return b; }
  let vc = d1 * d4 - d3 * d2;
  if (vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0) { return a + ab * (d1 / (d1 - d3)); }
  let cp = p - c; let d5 = dot(ab, cp); let d6 = dot(ac, cp);
  if (d6 >= 0.0 && d5 <= d6) { return c; }
  let vb = d5 * d2 - d1 * d6;
  if (vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0) { return a + ac * (d2 / (d2 - d6)); }
  let va = d3 * d6 - d5 * d4;
  if (va <= 0.0 && d4 - d3 >= 0.0 && d5 - d6 >= 0.0) { return b + (c - b) * ((d4 - d3) / (d4 - d3 + d5 - d6)); }
  let den = 1.0 / (va + vb + vc);
  return a + ab * (vb * den) + ac * (vc * den);
}

// The surface just under the wheel's contact p, whose normal is n; ROAD where Better Editor has none. A cell's record: entries, flags
// (1: several parts share the cell, 2: a stock one among them), then per entry its surface + 1, boxes (where, how many),
// triangles (where, how many).
// Places are kept as a cell and a spot in it: some tracks are so far out that small steps are lost in the whole number.
fn surface_at(p: vec3f, n: vec3f) -> i32 {
  let c = floor(p / 5.0); var lp = p - c * 5.0; let under = lp - n * 0.1; let over = floor(under / 5.0);
  let g = vec3i(c + over); let lq = under - over * 5.0; lp -= over * 5.0; let l = cell(KIND_SURFACE, g.x, g.y, g.z);
  if (l.y == 0u) { return ROAD; }
  let count = min(l.y, 48u); let flags = W[l.x];
  var gaps: array<f32, 48>; var near = 1e30;
  if ((flags & 1u) != 0u) {
    let t = $OVER.touch?0.02;
    for (var i = 0u; i < count; i++) {
      let e = l.x + 1u + i * 5u; var best = 1e30;
      let from3 = W[e + 3u]; let to = from3 + W[e + 4u] * 9u;
      for (var k = from3; k < to; k += 9u) {
        let a = wv(k); let b = wv(k + 3u); let c = wv(k + 6u);
        if (any(lp < min(a, min(b, c)) - t) || any(lp > max(a, max(b, c)) + t)) { continue; }
        best = min(best, distance(lp, near_tri(lp, a, b, c)));
      }
      gaps[i] = select(1e30, best, best <= t); near = min(near, gaps[i]);
    }
    if (near > 1e29 && (flags & 2u) != 0u) { return ROAD; }
  }
  let every = near > 1e29; let most = near + $OVER.tie?0.002;
  for (var i = 0u; i < count; i++) {
    let e = l.x + 1u + i * 5u;
    if (W[e + 2u] == 0u || !(every || gaps[i] <= most)) { continue; }
    let o = W[e + 1u]; let d = lq - wv(o);
    let local = vec3f(dot(wv(o + 3u), d), dot(wv(o + 6u), d), dot(wv(o + 9u), d));
    for (var k = 0u; k < W[e + 2u]; k++) {
      let b = o + 12u + k * 7u;
      if (all(local >= wv(b)) && all(local <= wv(b + 3u))) { return i32(W[b + 6u]); }
    }
  }
  for (var i = 0u; i < count; i++) { let u = W[l.x + 1u + i * 5u]; if (u != 0u && (every || gaps[i] <= most)) { return i32(u) - 1; } }
  return ROAD;
}

// The nearest plastic face a hit pushed the car away from. w: 1 when there is one.
fn plastic_normal(p: vec3f, dir: vec3f, up: vec3f) -> vec4f {
  let g = vec3i(floor(p / 5.0)); var best = vec4f(0.0); var near = 3.5 * 3.5;
  for (var i = 0; i < 27; i++) {
    let l = cell(KIND_WALL, g.x + i / 9 - 1, g.y + (i / 3) % 3 - 1, g.z + i % 3 - 1);
    for (var k = l.x; k < l.x + l.y; k++) {
      let t = W[k]; let a = wv(t); let b = wv(t + 3u); let c = wv(t + 6u);
      let e = p - near_tri(p, a, b, c); let d = dot(e, e);
      if (d >= near) { continue; }
      var n = cross(b - a, c - a); let s = length(n);
      if (s < 1e-9) { continue; }
      n = n / s; if (dot(n, e) < 0.0) { n = -n; }
      if (dot(n, dir) < 0.3 || dot(n, up) > 0.5) { continue; }
      best = vec4f(n, 1.0); near = d;
    }
  }
  return best;
}
// The nearest magnet face: its normal, and how far it is (1e9: none).
fn magnet_near(p: vec3f, up: vec3f) -> vec4f {
  let g = vec3i(floor(p / 5.0)); var best = vec4f(0.0, 0.0, 0.0, 1e9); var near = $MAGNET.reach * $MAGNET.reach;
  for (var i = 0; i < 27; i++) {
    let l = cell(KIND_MAGNET, g.x + i / 9 - 1, g.y + (i / 3) % 3 - 1, g.z + i % 3 - 1);
    for (var k = l.x; k < l.x + l.y; k++) {
      let t = W[k]; let a = wv(t); let b = wv(t + 3u); let c = wv(t + 6u);
      let e = p - near_tri(p, a, b, c); let d = dot(e, e);
      if (d >= near) { continue; }
      var n = cross(b - a, c - a); let s = length(n);
      if (s < 1e-9) { continue; }
      n = n / s; if (dot(n, e) < 0.0) { n = -n; }
      if (dot(n, up) < $MAGNET.facing) { continue; }
      best = vec4f(n, sqrt(d)); near = d;
    }
  }
  return best;
}
// The top of the bobsleigh wall over a spot, for a wall facing o. 1e9: none.
fn ice_top(p: vec3f, o: vec2f) -> f32 {
  let l = cell(KIND_TOP, i32(floor(p.x / 5.0)), 0, i32(floor(p.z / 5.0))); var best = 1e9;
  for (var k = l.x; k < l.x + l.y; k++) {
    let t = W[k]; let v = wv(t); let a = wv(t + 3u) - v; let b = wv(t + 6u) - v; let q = p.xz - v.xz;
    let det = a.x * b.z - a.z * b.x;
    if (abs(det) < 1e-9) { continue; }
    let u = (q.x * b.z - q.y * b.x) / det; let w = (a.x * q.y - a.z * q.x) / det;
    if (u < 0.0 || w < 0.0 || u + w > 1.0) { continue; }
    let h = v.y + u * a.y + w * b.y;
    if (h < p.y || h >= best) { continue; }
    let n = vec2f(a.y * b.z - a.z * b.y, a.x * b.y - a.y * b.x);
    if (abs(dot(n, o)) > $ICE_TOP.lean * length(vec3f(n.x, det, n.y))) { continue; }
    best = h;
  }
  return best;
}

// Two boxes: the car's (axes R) and another (axes G). edges: also the axes across their edges.
fn boxes_meet(d: vec3f, R: mat3x3f, ha: vec3f, G: mat3x3f, hb: vec3f, edges: bool) -> bool {
  let M = transpose(R) * G; let t = transpose(R) * d;
  let A = mat3x3f(abs(M[0]), abs(M[1]), abs(M[2]));
  if (any(abs(t) > ha + A * hb)) { return false; }
  if (any(abs(transpose(M) * t) > hb + transpose(A) * ha)) { return false; }
  if (!edges) { return true; }
  for (var j = 0u; j < 3u; j++) {
    let j1 = (j + 1u) % 3u; let j2 = (j + 2u) % 3u;
    for (var i = 0u; i < 3u; i++) {
      let i1 = (i + 1u) % 3u; let i2 = (i + 2u) % 3u;
      if (1.0 - M[j][i] * M[j][i] < 1e-10) { continue; }
      let ra = ha[i1] * A[j][i2] + ha[i2] * A[j][i1]; let rb = hb[j1] * A[j2][i] + hb[j2] * A[j1][i];
      if (abs(t[i2] * M[j][i1] - t[i1] * M[j][i2]) > ra + rb) { return false; }
    }
  }
  return true;
}
const UNIT = mat3x3f(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, 1.0));
fn axes(o: u32) -> mat3x3f { return mat3x3f(wv(o), wv(o + 3u), wv(o + 6u)); }

// A zone: 52 words, see zoneWords in fx.ts.
fn zone_touch(z: u32, p: vec3f, R: mat3x3f, deck: bool) -> bool {
  let c = R * $3FX_BOX.c; let h = $3FX_BOX.h;
  let o = z + select(2u, 40u, deck); let lo = wv(o) - p; let hi = wv(o + 3u) - p;
  let r = abs(R[0]) * h.x + abs(R[1]) * h.y + abs(R[2]) * h.z;
  if (any(c + r < lo) || any(c - r > hi)) { return false; }
  if ((W[z + 1u] & 2u) != 0u) { return boxes_meet((wv(z + select(22u, 37u, deck)) - p) - c, R, h, axes(z + 25u), wv(z + select(34u, 46u, deck)), true); }
  return boxes_meet((lo + hi) * 0.5 - c, R, h, UNIT, (hi - lo) * 0.5, false);
}
fn zone_has(z: u32, p: vec3f, flat_: bool) -> bool {
  let lo = wv(z + 2u); let hi = wv(z + 5u);
  if (p.x < lo.x || p.x > hi.x || p.z < lo.z || p.z > hi.z || (!flat_ && (p.y < lo.y || p.y > hi.y))) { return false; }
  if ((W[z + 1u] & 2u) == 0u) { return true; }
  let d = p - wv(z + 22u); let h = wv(z + 34u);
  for (var k = 0u; k < 3u; k++) { let a = wv(z + 25u + k * 3u); if ((!flat_ || abs(a.y) < 0.5) && abs(dot(d, a)) > h[k]) { return false; } }
  return true;
}

fn spin_about(v: vec3f, u: vec3f, a: f32) -> vec3f {
  let c = cosine(a); let s = sine(a);
  return v * c + cross(u, v) * s + u * (dot(u, v) * (1.0 - c));
}
fn turn_body(c: ptr<function, Car>, u: vec3f, a: f32) {
  (*c).ang = spin_about((*c).ang, u, a);
  let s = small_sin(a * 0.5); let w = small_cos(a * 0.5); let q = (*c).quat;
  (*c).quat = normalize(vec4f(q.xyz * w + u * (s * q.w) + cross(u, q.xyz) * s, w * q.w - s * dot(u, q.xyz)));
}

// ---- tyres

fn row_of(f: i32) -> u32 { return select(select(u32(f), T_ROAD, f < 0), T_ROAD, f == 8); }
fn tyre_step(i: u32, row: u32, f: i32, heat: f32) {
  let hot = 1.0 + $TYRES.HEAT * heat; var wet = X.wet[i]; var ice = X.ice[i]; var mud = X.mud[i];
  let ices = f >= 0 && ((u32($v(X.vehicle, ices)) >> u32(f)) & 1u) != 0u;
  if ($t(row, soak) > 0.0) { wet = min(1.0, wet + $t(row, soak) * DT); }
  if ($t(row, freeze) > 0.0 && wet > 0.0) { let k = wet * $t(row, freeze) * DT; wet -= k; if (ices) { ice = min(1.0, ice + k * $TYRES.iceGain); } }
  if ($t(row, ice) > 0.0 && ices) { ice = min(1.0, ice + $t(row, ice) * DT); }
  if (wet > 0.0) { wet = max(0.0, wet - min($t(row, dryMax), $t(row, dry) * hot) * DT); }
  if (ice > 0.0) { ice = max(0.0, ice - $t(row, thaw) * hot * DT); }
  if (mud < $t(row, mudCap)) { mud = min($t(row, mudCap), mud + $t(row, mud) * DT); }
  if (wet > 0.0) { mud = min(1.0, mud + $t(row, wetMud) * wet * DT); }
  if (mud > 0.0) { mud = max(0.0, mud - $t(row, wear) * hot * $v(X.vehicle, shed) * DT); }
  X.wet[i] = wet; X.ice[i] = ice; X.mud[i] = mud;
}
fn tyre_factor(i: u32, row: u32) -> f32 {
  let wet = X.wet[i]; let ice = X.ice[i]; let mud = X.mud[i];
  if (wet == 0.0 && ice == 0.0 && mud == 0.0) { return 1.0; }
  var a = 1.0 - $t(row, wetLoss) * wet;
  if (i >= 2u && $t(row, wetLossRear) >= 0.0) { a = 1.0 - $t(row, wetLossRear) * pow(wet, $t(row, wetCurveRear)); }
  let b = 1.0 - $t(row, iceLoss) * ice; let m = 1.0 - $t(row, mudLoss) * mud;
  return max(a * b * m, $TYRES.KEEP * min(a, min(b, m)));
}

// ---- before the tick

fn fx_clear() {
  X.boost = 0.0; X.boost_left = 0.0; X.reactor = 0.0; X.reactor_left = 0.0; X.slow = 0.0;
  X.no_engine = 0.0; X.no_brake = 0.0; X.no_steer = 0.0; X.cruise = 0.0; X.fragile = 0.0; X.no_grip = 0.0;
}

// The keys as the effects leave them.
fn fx_controls(keys_in: u32) -> u32 {
  var r = keys_in & 15u; var reset = (keys_in & C_RESET) != 0u;
  if (X.pulse != 0.0) { reset = true; X.pulse = 0.0; }
  if (reset) {
    fx_clear();
    X.bug = 0.0; X.catch_ramp = 0.0; X.grip_ramp = 0.0; X.kick_left = 0.0; X.no_brake_left = 0.0; X.ice_spin = 0.0;
    X.want = 0.0; X.neo = 0.0; X.just_reset = 1.0;
  }
  if (X.no_engine != 0.0) { r &= ~C_UP; }
  if (X.no_brake != 0.0) { r &= ~C_DOWN; }
  let s = select(0.0, 1.0, (keys_in & C_LEFT) != 0u) - select(0.0, 1.0, (keys_in & C_RIGHT) != 0u); let down = (keys_in & C_DOWN) != 0u;
  X.ctl_frames += 1.0;
  if (s != 0.0 && s == X.steer_was) { X.steer_held += 1.0; }
  else if (s != 0.0) {
    if (X.steer_was == 0.0 && X.neo_armed != 0.0 && X.steer_gap >= $KICK.neo.gap.0 && X.steer_gap <= $KICK.neo.gap.1) { X.neo_at = X.ctl_frames; X.neo_side = s; }
    if (X.steer_was != 0.0) { X.neo_armed = 0.0; }
    X.steer_held = 1.0;
  } else {
    if (X.steer_was != 0.0) { X.neo_armed = select(0.0, 1.0, X.steer_held >= $KICK.neo.held); X.steer_gap = 0.0; }
    X.steer_gap = min(1e6, X.steer_gap + 1.0);
    X.steer_held = 0.0;
  }
  X.steer_was = s;
  if (down && X.down_raw == 0.0) { X.brake_at = X.ctl_frames; X.tap_side = s; }
  if (X.neo_at >= 0.0 && X.ctl_frames - X.neo_at > $KICK.neo.brake) { X.neo_at = -1.0; }
  if (X.neo_at >= 0.0 && s == X.neo_side && abs(X.brake_at - X.neo_at) <= $KICK.neo.brake && (down || X.ctl_frames == X.brake_at) && X.can_neo != 0.0) {
    X.want = 1.0; X.want_side = s; X.neo_at = -1.0; X.neo_armed = 0.0; X.tap_side = 0.0; X.no_brake_left = $KICK.neo.noBrake;
  } else if (!down && X.down_raw != 0.0 && X.tap_side != 0.0 && s == X.tap_side && X.ctl_frames - X.brake_at <= $KICK.s4d.tap && X.can_tap != 0.0) { X.want = 2.0; X.want_side = s; }
  X.down_raw = select(0.0, 1.0, down);
  if (X.no_brake_left > 0.0) { X.no_brake_left -= 1.0; r &= ~C_DOWN; }
  if (X.no_steer != 0.0) { r &= ~(C_LEFT | C_RIGHT); }
  if (X.cruise != 0.0) { r = (r | C_UP) & ~C_DOWN; }
  ctl = r; gas = (r & (C_UP | C_DOWN)) == C_UP;
  return r | select(0u, C_RESET, reset);
}

fn fx_suspension(c: Car) {
  let V = X.vehicle;
  w_rest = vec4f(REST); w_press = vec4f(200.0); w_relax = vec4f(1.35); w_roll = 0.5;
  if ($v(V, soft) != 0.0) {
    let rest = REST + $v(V, rest); w_roll = 0.5 * $v(V, roll);
    for (var i = 0u; i < 4u; i++) {
      let L = c.susp[i]; let on = (c.wheels & (1u << i)) != 0u;
      let past = select(0.0, max(0.0, $v(V, stop) - L), on); let bd = select(0.0, $v(V, bumpDamp), past > 0.0);
      w_rest[i] = select(rest, rest - (1.0 - $v(V, stiff)) * (rest - L) + $v(V, bump) * past, on && L < rest);
      w_press[i] = 200.0 * max($v(V, dampIn), bd); w_relax[i] = 1.35 * max($v(V, damp), bd);
    }
  }
  reach = max(w_rest.x, max(w_rest.y, max(w_rest.z, w_rest.w))) + RADIUS;
}

// Whether the car stands still this tick: slow motion drives every other one.
fn fx_held() -> bool {
  if (X.slow == 0.0 || X.has_state == 0.0) { return false; }
  X.slow_tick = 1.0 - X.slow_tick;
  return X.slow_tick != 0.0;
}

// ---- after the tick

fn engine_keep(on: ptr<function, array<f32, 9>>, spd: f32, loose: f32, contacts: f32) -> f32 {
  let V = X.vehicle; var keep = 1.0;
  for (var u = 0u; u < 9u; u++) { if ((*on)[u] > 0.0 && $s(u, engine) != 0.0) { keep -= $s(u, engine) * (*on)[u] / 4.0 / kf($vAt(V, grip0) + u + 1u); } }
  for (var i = 0u; i < 3u; i++) {
    if (spd < kf($vAt(V, until0) + i * 2u)) {
      let k = kf($vAt(V, until0) + i * 2u + 1u); let L = $v(V, loose);
      keep *= select(k, k + (L - k) * loose / max(1.0, contacts), L != 0.0 && loose > 0.0);
      break;
    }
  }
  return keep;
}
fn slippery(i: u32, f: i32, row: u32, slide: f32) -> f32 {
  var k = 0.0;
  if (f >= 0) { if ($s(u32(f), icy) != 0.0) { k = $SLIDE_DRIVE.ice; } else if ($s(u32(f), loose) != 0.0) { k = $SLIDE_DRIVE.loose * slide; } }
  if (X.wet[i] > 0.0 && $t(row, slick) != 0.0) { k = max(k, pow(X.wet[i], $t(row, wetCurveRear)) * $SLIDE_DRIVE.wet); }
  if (X.ice[i] > 0.0) { k = max(k, X.ice[i] * $SLIDE_DRIVE.iced); }
  return k;
}
fn slick_held(slip: f32, cap: f32) -> f32 {
  let x = sgn(slip) * max(0.0, abs(slip) - cap);
  return $i(ICE_SLICK, selfMax) * tanh($i(ICE_SLICK, self) * x / $i(ICE_SLICK, selfMax));
}
fn start_kick(c: ptr<function, Car>, side: f32, deg: f32, frames: f32, rear: f32, spd: f32) {
  X.kick_left = frames; X.kick_frames = frames; X.kick_rear = rear; X.kick_side = side; X.kick_deg = deg;
  if (X.tap_v > spd && spd > 1.0 && X.ctl_frames - X.tap_at < 400.0) { (*c).vel *= min(X.tap_v / spd, 1.25); }
}
fn turn_toward(c: ptr<function, Car>, g: vec3f, slip: f32, deg: f32, side: f32) {
  let want = -side * deg * PI / 180.0;
  turn_body(c, g, clamp((slip - want) * $KICK.gain, -$KICK.step, $KICK.step));
}
fn window(x: f32, a: f32, b: f32, c: f32, d: f32) -> f32 { return smooth1((x - a) / (b - a)) * (1.0 - smooth1((x - c) / (d - c))); }

// The zones the car is in. Returns the word a bumper or plate it meets is at.
struct Zoned { water: u32, kick: u32, plate: f32 }
fn fx_enter(z: u32, c: ptr<function, Car>, out: ptr<function, Zoned>) {
  let kind = W[z]; let p = (*c).pos;
  if (kind <= 4u) {
    let t = select(kind, 1u + u32((*c).frame) % 3u, kind == 4u);
    if ((W[z + 1u] & 1u) != 0u) { (*out).plate = max((*out).plate, kf($turbo + t * 3u + 2u)); return; }
    X.boost = f32(t); X.boost_left = kf($turbo + t * 3u + 1u);
  } else if (kind <= 10u) {
    let two = kind == 7u || kind == 8u || kind == 10u; let arrow = select(1.0, -1.0, kind == 6u || kind == 8u);
    let a = wv(z + 12u) * -arrow; var d = p - X.last_p;
    if (X.has_last == 0.0 || abs(d.x) + abs(d.y) + abs(d.z) >= 5.0) { d = vec3f(0.0); }
    let s = length(d); var along = dot(d, a);
    if (!(s > 1e-6 && abs(along) >= $REACTOR_PICK.band?0.2 * s)) { along = dot(quat_mat((*c).quat)[2], a); }
    X.reactor = select(1.0, 3.0, two) + select(1.0, 0.0, along >= 0.0);
    X.reactor_left = kf($reactor + u32(X.reactor) * 4u);
  }
  switch (kind) {
    case 11u: { X.slow = 1.0; }
    case 12u: { fx_clear(); }
    case 13u: { X.wet = vec4f(0.0); X.ice = vec4f(0.0); X.mud = vec4f(0.0); X.no_grip = 0.0; }
    case 14u: { X.no_grip = $NOGRIP.frames; }
    case 15u: { X.no_engine = 1.0; }
    case 16u: { X.no_brake = 1.0; }
    case 17u: { X.no_steer = 1.0; }
    case 18u: { X.cruise = 1.0; }
    case 19u: { X.fragile = 1.0; }
    case 20u, 21u: { (*out).kick = z; }
    case 22u, 23u, 24u, 25u: {
      let v = select(kind - 21u, 0u, kind == 25u);
      if (X.vehicle != f32(v)) { X.wet = vec4f(0.0); X.ice = vec4f(0.0); X.mud = vec4f(0.0); }
      X.vehicle = f32(v);
    }
    default: {}
  }
}
fn deck_touch(z: u32, c: ptr<function, Car>, R: mat3x3f) -> bool {
  if ((W[z + 1u] & 4u) == 0u) { return true; }
  let up = wv(z + 18u); let base = wv(z + 37u);
  for (var i = 0u; i < 4u; i++) { if (((*c).wheels & (1u << i)) != 0u && abs(dot((*c).pos - base + hit_r[i], up)) <= wf(z + 21u) * 0.5 + 0.5) { return true; } }
  return dot(R[1], up) < 0.5 && zone_touch(z, (*c).pos, R, true);
}
fn fx_zones(c: ptr<function, Car>, R: mat3x3f) -> Zoned {
  var out = Zoned(0u, 0u, 0.0); let p = (*c).pos; let base = W[2];
  for (var s = 0u; s < 8u; s++) {
    if (X.inside[s] == 0.0) { continue; }
    let z = base + (u32(X.inside[s]) - 1u) * 52u;
    var hit = false;
    if (W[z] >= 26u) { hit = zone_has(z, p, false); } else { hit = zone_touch(z, p, R, false); }
    if (!hit) { X.inside[s] = 0.0; X.holds[s] = 0.0; }
  }
  let l = cell(KIND_ZONE, i32(floor(p.x / 20.0)), i32(floor(p.y / 20.0)), i32(floor(p.z / 20.0)));
  for (var k = l.x; k < l.x + l.y; k++) {
    let id = W[k]; let z = base + id * 52u; let wet = W[z] >= 26u;
    var slot_at = 9u; var spare = 9u;
    for (var s = 0u; s < 8u; s++) { if (X.inside[s] == f32(id + 1u)) { slot_at = s; } else if (X.inside[s] == 0.0) { spare = s; } }
    if (wet && p.y >= wf(z + 3u) - 1.0 && p.y <= wf(z + 8u) + 3.0 && zone_has(z, p, true)) { out.water = z; }
    if (slot_at < 9u) { if (X.holds[slot_at] != 0.0) { out.plate = max(out.plate, kf($turbo + u32(X.holds[slot_at]) * 3u + 2u)); } continue; }
    var hit = false;
    if (wet) { hit = zone_has(z, p, false); } else { hit = zone_touch(z, p, R, false); }
    if (!hit || !deck_touch(z, c, R)) { continue; }
    if (spare < 9u) {
      X.inside[spare] = f32(id + 1u);
      X.holds[spare] = select(0.0, f32(select(W[z], 1u + u32((*c).frame) % 3u, W[z] == 4u)), (W[z + 1u] & 1u) != 0u);
    }
    fx_enter(z, c, &out);
  }
  return out;
}

fn fx_passed(c: ptr<function, Car>) -> bool {
  let n = u32(X.last_cp);
  if (n >= W[4]) { return false; }
  let at = W[3] + n * 2u; let from3 = W[at];
  for (var i = 0u; i < W[at + 1u]; i++) {
    let o = from3 + i * 15u;
    if (in_gate(*c, Gate(vec4f(wv(o), 0.0), vec4f(wv(o + 3u), wf(o + 12u)), vec4f(wv(o + 6u), wf(o + 13u)), vec4f(wv(o + 9u), wf(o + 14u))))) { return true; }
  }
  return false;
}

fn fx_step(c: ptr<function, Car>, R: mat3x3f) {
  let p = (*c).pos; let speed = (*c).speed;
  let up = R[1]; let left = R[0]; let f = R[2]; let bits = (*c).wheels;
  X.has_state = X.slow; X.quat_was = (*c).quat;
  let jump = abs(p - X.last_p);
  let moved = X.has_last != 0.0 && jump.x + jump.y + jump.z > 5.0;
  if (moved || (X.just_reset != 0.0 && X.last_cp > 0.0)) {
    fx_clear(); X.vehicle = X.cp_vehicle; X.hit_frames = 0.0; X.steady = 0.0; X.bounce_wait = 0.0; X.chain_left = 0.0; X.chain_level = 1.0;
    X.wet = vec4f(0.0); X.ice = vec4f(0.0); X.mud = vec4f(0.0);
  }
  if (fx_passed(c)) { fx_clear(); X.cp_vehicle = X.vehicle; X.last_cp += 1.0; }
  let zoned = fx_zones(c, R);
  if (X.fragile != 0.0 && X.speed_was - speed > 12.0) { X.pulse = 1.0; }
  X.speed_was = speed;

  var v = (*c).vel;
  let lat = dot(v, left); let fwd = dot(v, f);
  let slip = heading(lat, abs(fwd)); let side = abs(slip); let deg = side * 180.0 / PI;
  let steer = select(0.0, 1.0, (ctl & C_LEFT) != 0u) - select(0.0, 1.0, (ctl & C_RIGHT) != 0u); let braking = (ctl & C_DOWN) != 0u;
  let counter = length(vec2f(lat, fwd)) > $SLIDE.minSpeed && steer != 0.0 && sgn(steer) == sgn(lat) && side > $SLIDE.from;
  X.catch_ramp = select(max(0.0, X.catch_ramp - 1.0 / $SLIDE.hold), min(1.0, X.catch_ramp + 1.0 / $SLIDE.rampIn), counter);
  let ease = smooth1(X.catch_ramp);
  if (steer != 0.0 && steer == X.grip_side) { X.grip_ramp = min(1.0, X.grip_ramp + 1.0 / $TURN_BUILD.frames); }
  else if (X.grip_ramp > 0.0) { X.grip_ramp = max(0.0, X.grip_ramp - $TURN_BUILD.fade / $TURN_BUILD.frames); }
  else { X.grip_side = steer; }
  X.grip_idle = select(min(1e6, X.grip_idle + 1.0), 0.0, steer != 0.0);
  if (zoned.kick != 0u) {
    let z = zoned.kick; let P = wv(z + 18u); var q = cross(v, P); let n = length(q);
    if (n > 1e-6) { q = q / n; } else { q = wv(z + 15u); }
    let off = dot(p - wv(z + 9u), q); let way = select(1.0, sgn(off), abs(off) > $BUMPER.centre);
    let two = W[z] == 21u;
    v += q * (way * select($BUMPER.Bumper.side, $BUMPER.Bumper2.side, two)) + P * select($BUMPER.Bumper.up, $BUMPER.Bumper2.up, two);
  }

  // The wheels: what each stands on sets its grip for the next tick.
  let car = X.vehicle; let help = $v(car, iceAssist);
  let ng = select(0.0, min(1.0, X.no_grip / $NOGRIP.fade), X.no_grip > 0.0);
  let loose_slide = smooth1((deg - $SLIDE_DRIVE.looseSlip.0) / ($SLIDE_DRIVE.looseSlip.1 - $SLIDE_DRIVE.looseSlip.0));
  let top_rest = 9.81 / INV_MASS / 4.0;
  var on: array<f32, 9>; var tyre_on: array<f32, 9>; var front_load: array<f32, 9>;
  var plastic = 0.0; var wet_roll = 0.0; var slide_wheels = 0.0; var slide_on = 0.0; var slide_ice = false;
  var launch_wheels = 0.0; var launch = 0.0; var launch_until = 1.0; var drag_wheels = 0.0; var drag = 0.0;
  var expo_wheels = 0.0; var expo = 0u; var ice_wheels = 0.0; var ice = NO_ICE; var loose_wheels = 0.0;
  var drive = 0.0; var straight = 0.0; var straight_cap = 0.0; var kinds = vec3f(0.0); var neo_wheels = 0.0; var contacts = 0.0;
  var g = vec3f(0.0);
  let wet_sky = zoned.water != 0u && p.y - $WATER.under < wf(zoned.water + 8u);
  for (var i = 0u; i < 4u; i++) {
    let heat = clamp((0.9 - skid[i]) / 0.5, 0.0, 1.0);
    if ((bits & (1u << i)) == 0u) { tyre_step(i, select(T_AIR, T_WATER, wet_sky), -2, heat); continue; }
    contacts += 1.0;
    let n = hit_n[i]; let at = p + hit_r[i]; let s = surface_at(at, n); let has = s >= 0; let u = u32(max(s, 0)); let row = row_of(s);
    let load = hit_f[i];
    var grip = 1.0;
    if (has) {
      on[u] += 1.0;
      grip = select($s(u, gripRear), $s(u, gripFront), i < 2u);
      if ($s(u, brakeGrip) != 0.0 && braking) { grip = min(grip, $s(u, brakeGrip)); }
    }
    grip *= kf(select($vAt(car, grip0), $vAt(car, rear0), i >= 2u) + select(u + 1u, 0u, !has || u == 8u));
    if (grip > 1.0) { let rest = top_rest * select(1.0, $s(u, loadCap), has); if (load > rest) { grip = 1.0 + (grip - 1.0) * rest / load; } }
    if (has && $s(u, bounce) != 0.0) { plastic += 1.0; }
    if (has && $s(u, loose) != 0.0) { loose_wheels += 1.0; }
    if (X.bug > 0.0) { grip *= $BUG.grip; }
    let tk = tyre_factor(i, row); grip *= tk;
    grip *= 1.0 - (1.0 - $NOGRIP.grip) * ng;
    if (i >= 2u && X.kick_left > 0.0 && deg < X.kick_deg) { grip *= 1.0 - (1.0 - X.kick_rear) * (X.kick_left / X.kick_frames); }
    if (has) { tyre_on[u] += tk; if (i < 2u) { front_load[u] += load; } }
    if (X.wet[i] > 0.0) { wet_roll += $t(row, wetRoll) * X.wet[i]; if ($t(row, slick) != 0.0) { slide_wheels += X.wet[i]; slide_on += 1.0; slide_ice = true; } }
    g += n;
    let e = select(0.0, drive_f, i >= 2u) * DT; let had = X.grip[i] * 3.0;
    if (gas && e > 0.0 && load > 0.0) {
      let alone = min(1.0, load * DT * had / (0.5 * e));
      let sd = max(ng * $SLIDE_DRIVE.ice, slippery(i, s, row, loose_slide));
      straight += e; straight_cap += load * DT * had;
      let al = alone + (1.0 - alone) * ng;
      if (sd > 0.0 && al > skid[i]) { drive += e * (al - skid[i]) * sd; }
    }
    var k_ice = 0.0; var k_low = 0.0;
    if (has) {
      if ($s(u, icy) != 0.0) { k_ice = $SLIDE_TECH.speed.ice.ice; }
      if ($s(u, loose) != 0.0 && u != 7u) { k_low = $SLIDE_TECH.speed.low.loose; } else if (u == 0u) { k_low = $SLIDE_TECH.speed.low.plastic; }
      if (u == 8u) { kinds.z += $SLIDE_TECH.speed.road.tech; }
      if (u == 0u || u == 5u || u == 6u || u == 8u || (u == 1u && X.wet[i] < 0.05 && X.ice[i] < 0.5)) { neo_wheels += 1.0; }
    }
    if (X.ice[i] > 0.0) { k_ice = max(k_ice, X.ice[i] * $SLIDE_TECH.speed.ice.iced); }
    if (X.wet[i] > 0.0 && $t(row, slick) != 0.0) { k_low = max(k_low, pow(X.wet[i], $t(row, wetCurveRear)) * $SLIDE_TECH.speed.low.wet); }
    kinds.x += k_ice; kinds.y += k_low;
    X.grip[i] = grip;
    tyre_step(i, select(row, T_WATER, zoned.water != 0u && at.y < wf(zoned.water + 8u)), s, heat);
    if (has) {
      if ($s(u, drag) != 0.0) { drag_wheels += 1.0; drag = $s(u, drag); }
      if ($s(u, expoEnd) != 0.0) { expo_wheels += 1.0; expo = u; }
      if ($i(u, is) != 0.0) { ice_wheels += 1.0; ice = u; }
      if ($s(u, launch) > 0.0 && !(help != 1.0 && $s(u, icy) != 0.0)) { launch_wheels += 1.0; launch = $s(u, launch); launch_until = $s(u, launchUntil); }
    }
  }
  var w = (*c).ang;
  {
    var ya = 0.0; var yw = 0.0;
    for (var u = 0u; u < 9u; u++) { if (on[u] > 0.0 && $s(u, yawAcc) != 0.0) { ya += $s(u, yawAcc) * on[u]; yw += on[u]; } }
    if (yw >= 2.0 && X.has_yaw != 0.0) {
      let lim = ya / yw * DT; let yaw = dot(w, up); let d = yaw - X.yaw_was;
      if (abs(d) > lim) { w += up * (X.yaw_was + sgn(d) * lim - yaw); }
    }
  }
  if (straight > 0.0) { straight *= min(1.0, straight_cap / (0.5 * straight)); }
  let caught = $SLIDE.maxRate * tanh($SLIDE.catchRate * slip / $SLIDE.maxRate);
  if (ease > 0.0 && plastic >= 2.0) { w += up * ((caught - dot(w, up)) * $SLIDE.pull * ease); }
  var kink = false;
  for (var i = 0u; i < 3u; i++) { for (var j = i + 1u; j < 4u; j++) { if (((bits >> i) & 1u) + ((bits >> j) & 1u) == 2u && dot(hit_n[i], hit_n[j]) < $BUG.kink) { kink = true; } } }
  if (contacts >= 1.0 && X.air >= $BUG.air) { X.landing = $BUG.window; } else if (X.landing > 0.0) { X.landing -= 1.0; }
  let spd = length(v);
  X.air = select(0.0, X.air + 1.0, contacts == 0.0);
  if (X.bug == 0.0 && gas && ((contacts >= 2.0 && X.landing > 0.0) || (contacts >= 3.0 && kink)) && side >= $BUG.minSlip && spd >= $BUG.minSpeed) { X.bug = $BUG.frames; X.bug_v = spd; X.landing = 0.0; }
  if (X.bug > 0.0) {
    X.bug -= 1.0;
    if (!gas || side < $BUG.endSlip || X.air > $BUG.air) { X.bug = 0.0; }
    else { X.bug_v = max(spd, X.bug_v * $BUG.keep - 0.00981 * (v.y / spd)); if (spd < X.bug_v) { v *= X.bug_v / spd; } }
  }

  // Ice, wet wood and no grip.
  var ice_weight = 1.0; var slick = false;
  if (ice_wheels < 2.0 && slide_wheels > 0.0) {
    if (ice == NO_ICE) { ice = ICE_SLICK; slick = true; }
    if (slick) { ice_weight = pow(min(1.0, slide_wheels / 4.0), $i(ICE_SLICK, curve)); ice_wheels += slide_on; } else { ice_weight = min(1.0, slide_wheels / 2.0); ice_wheels += slide_wheels; }
  }
  if (ng > 0.0 && contacts >= 2.0 && !(ice != NO_ICE && !slick && ice_wheels >= 2.0)) { ice = ICE_NOGRIP; slick = false; ice_weight = ng; ice_wheels = contacts; }
  let on_ice = ice_wheels >= 2.0 || ice_weight < 1.0;
  let ice_brake = !slick && on_ice && braking && spd > $ICE_BRAKE.minSpeed?1e9;
  let spinning = ice_brake && steer != 0.0 && ((X.ice_spin > 0.0 && steer == X.ice_side) || (!counter && (X.ice_spin > 0.0 || fwd > 0.0)));
  if (spinning && X.ice_spin == 0.0) { X.ice_side = steer; }
  X.ice_spin = select(max(0.0, X.ice_spin - 1.0 / $ICE_BRAKE.fall?150), min(1.0, X.ice_spin + 1.0 / $ICE_BRAKE.ramp?250), spinning && steer == X.ice_side);
  if (on_ice) {
    let yaw = dot(w, up); let sp = select(X.ice_spin, 0.0, slick); let tight = ice_brake && counter && fwd > 0.0 && !(spinning && steer == X.ice_side);
    var d = -yaw * $i(ice, spin);
    if (steer != 0.0) {
      let want = steer * ($i(ice, yaw) + ($ICE_BRAKE.spin.yaw?0 - $i(ice, yaw)) * sp) * select(1.0, $ICE_BRAKE.counter.yaw?1, tight) * min(1.0, spd / 15.0) * select(1.0, $i(ICE_SLICK, lift), slick && !gas);
      d = (want - yaw) * ($i(ice, pull) + ($ICE_BRAKE.spin.pull?0 - $i(ice, pull)) * sp) * help;
    } else if (slick && side < 1.2 && spd > 3.0) { d = (slick_held(slip, 0.0) - yaw) * $i(ICE_SLICK, selfPull); }
    d *= ice_weight;
    if (slick && steer != 0.0) { d += slick_held(slip, $i(ICE_SLICK, angle) * pow(ice_weight, $i(ICE_SLICK, capCurve))) * $i(ICE_SLICK, capPull); }
    w += up * d;
    let sn = sine(side); let turn = sgn(slip) * min(side, help * $i(ice, align) * (1.0 - $ICE_BRAKE.spin.free?0 * sp) * select(1.0, $ICE_BRAKE.counter.align?1, tight) * sn * DT * (ice_wheels / 4.0));
    if (spd > 1.0 && turn != 0.0 && side < 1.4) { v = spin_about(v, up, -turn) * (1.0 - $i(ice, loss) * sn * sn * DT * (ice_wheels / 4.0)); }
    if ($i(ice, stick) != 0.0) {
      let nl = length(g); let a = g / select(nl, 1.0, nl == 0.0); let follow = $i(ice, follow);
      v -= a * ($i(ice, stick) * DT);
      if (follow != 0.0 && nl > 0.0 && a.y < 0.9) {
        let h = heading(a.x, a.z);
        if (X.has_wall != 0.0) { let dh = h - X.wall_h; X.wall_rate += (abs(dh - 2.0 * PI * round(dh / (2.0 * PI))) * 1000.0 - X.wall_rate) * 0.05; }
        X.wall_h = h; X.has_wall = 1.0;
      } else { X.has_wall = 0.0; X.wall_rate *= 0.995; }
      if (follow != 0.0 && nl > 0.0 && a.y < $i(ice, from)) {
        let wall = normalize(vec3f(-a.x * a.y, 1.0 - a.y * a.y, -a.z * a.y)); let climb = dot(v, wall);
        if (climb > 0.0) {
          var near = 1.0 - a.y / $i(ice, from); var h = 9u; var hub = -1e9;
          for (var i = 0u; i < 4u; i++) {
            if (((bits >> i) & 1u) != 0u && (h == 9u || hit_r[i].y > hit_r[h].y)) { h = i; }
            hub = max(hub, p.y + (R * WHEEL[i]).y - up.y * (*c).susp[i]);
          }
          let o = -hit_n[h].xz; let ol = length(o); let at = p + hit_r[h]; var top = 1e9;
          if (ol > 0.05) { let q = o / ol; top = ice_top(vec3f(at.x + q.x * $ICE_TOP.reach, at.y - $ICE_TOP.below, at.z + q.y * $ICE_TOP.reach), q); }
          if (top < 1e8) { near = min(near, 1.0 - (top - at.y - $ICE_TOP.hold) / $ICE_TOP.band); }
          var aim_go = 0.0; var lip_go = 0.0;
          if ($i(ice, aim1) != 0.0) {
            let aim = asin(clamp(dot(f, wall), -1.0, 1.0)) * 180.0 / PI + select(0.0, $i(ice, aimSteer), steer * dot(left, wall) > 0.5);
            aim_go = smooth1((aim - $i(ice, aim0)) / ($i(ice, aim1) - $i(ice, aim0)));
          }
          if ($i(ice, lip1) != 0.0 && top < 1e8) { lip_go = smooth1((hub - top - $i(ice, lip0)) / ($i(ice, lip1) - $i(ice, lip0))); }
          let before = length(v); let cap = $i(ice, followMax) + $i(ice, followCurve) * length(v.xz) * X.wall_rate;
          if (near > 0.0) { v -= wall * (min(climb * min(1.0, follow * DT * near * near), cap * DT * near * near) * (1.0 - aim_go) * (1.0 - lip_go)); }
          let after = length(v);
          if (after > 1e-6) { v *= before / after; }
        }
      }
    }
  }

  // The engine's helpers.
  var launch_a = 0.0;
  if (gas && launch_wheels > 0.0) { let fade = 1.0 - spd / launch_until; if (fade > 0.0) { launch_a = launch * fade * (launch_wheels / 4.0); v += f * (launch_a * DT); } }
  let keep = engine_keep(&on, spd, loose_wheels, contacts);
  if (drive > 0.0) { v += f * (drive * INV_MASS * keep); }
  var expo_a = 0.0;
  if (gas && expo_wheels > 0.0) {
    let now = abs(speed) / 3.6; let fade = clamp(($s(expo, expoEnd) - now) / ($s(expo, expoEnd) - $s(expo, expoPeak)), 0.0, 1.0);
    expo_a = min($s(expo, expoMax), $s(expo, expoPush) * (exp(now / $s(expo, expoScale)) - 1.0)) * fade * (expo_wheels / 4.0);
    v += f * (expo_a * DT);
  }

  let gl = length(g); let gu = g / max(gl, 1e-9); let square = select(0.0, dot(up, gu), gl > 0.0);
  (*c).vel = v; (*c).ang = w;
  for (var u = 0u; u < 9u; u++) {
    if (on[u] == 0.0 || $s(u, turns) == 0.0 || X.bug > 0.0) { continue; }
    let lo = cosine($s(u, level1) * PI / 180.0); let hi = cosine($s(u, level0) * PI / 180.0); let level = clamp((square - lo) / (hi - lo), 0.0, 1.0);
    if (level == 0.0) { continue; }
    let r = X.grip_ramp; let start = $TURN_BUILD.slow + ($TURN_BUILD.tap - $TURN_BUILD.slow) * clamp((spd - $TURN_BUILD.slowFrom) / ($TURN_BUILD.slowTo - $TURN_BUILD.slowFrom), 0.0, 1.0);
    let held = 1.0 - (1.0 - start) * (1.0 - r * r * (3.0 - 2.0 * r)); let build = select(held + (1.0 - held) * smooth1(X.grip_idle / $TURN_BUILD.settle), held, steer != 0.0);
    let k = lerp_table(select(u, u + 9u, steer == 0.0 && $s(u, turns) > 1.0), spd);
    let light = min(1.0, front_load[u] / top_rest);
    let a = fwd * small_sin(wheel_turn) / small_cos(wheel_turn) / (WHEEL[0].z - WHEEL[2].z) * k * build * max(0.0, 1.0 - side / 0.35) * level * (tyre_on[u] / on[u]) * kf($vAt(car, grip0) + u + 1u) * (on[u] / 4.0) * light * (1.0 - ng) * DT;
    if (a != 0.0 && !(steer != 0.0 && wheel_turn * steer < 0.0)) { (*c).vel = spin_about((*c).vel, gu, a); turn_body(c, gu, a); }
  }
  if (drag_wheels > 0.0) { let q = drag_wheels / 4.0; (*c).vel *= 1.0 - drag * DT * q * q; }
  let sm = sine(min(side, PI / 2.0)); var roll = wet_roll / 4.0;
  for (var u = 0u; u < 9u; u++) { if (on[u] > 0.0) { (*c).vel *= 1.0 - ($s(u, roll) + $s(u, slide) * sm * sm) * (on[u] / 4.0) * DT; roll += $s(u, roll) * on[u] / 4.0; } }
  if (wet_roll > 0.0) { (*c).vel *= 1.0 - (wet_roll / 4.0) * DT; }

  // Slides: neoslides, taps and speedslides.
  let kmh = spd * 3.6; let road = kinds.z > kinds.y;
  let best = lerp_table(select(18u, 19u, road), kmh);
  let tap_ground = contacts >= 2.0 && kinds.y + kinds.z > kinds.x && kmh >= select($SLIDE_TECH.speed.low.kmh.1, $SLIDE_TECH.speed.road.kmh.1, road);
  if (braking && X.down_was == 0.0) { X.tap_v = spd; X.tap_at = X.ctl_frames; }
  X.down_was = select(0.0, 1.0, braking);
  X.can_neo = select(0.0, 1.0, contacts >= 2.0 && neo_wheels * 2.0 >= contacts && kmh >= $KICK.neo.minKmh && X.bug == 0.0);
  X.can_tap = select(0.0, 1.0, tap_ground && X.bug == 0.0);
  if (X.want != 0.0) {
    if (X.want == 1.0 && X.can_neo != 0.0) { start_kick(c, X.want_side, $KICK.neo.deg, $KICK.neo.frames, $KICK.neo.rear, spd); X.neo = 1.0; }
    else if (X.want == 2.0 && X.can_tap != 0.0) { start_kick(c, X.want_side, best, $KICK.s4d.frames, $KICK.s4d.rear, spd); }
    X.want = 0.0;
  }
  if (steer == 0.0 || steer != X.auto_side) { X.auto_side = 0.0; }
  if (steer != 0.0 && X.auto_side == 0.0 && X.kick_left == 0.0 && tap_ground && kmh >= $KICK.auto.kmh.0 && contacts >= 3.0) {
    let ms = $KICK.auto.ms.0 + ($KICK.auto.ms.1 - $KICK.auto.ms.0) * min(1.0, (kmh - $KICK.auto.kmh.0) / ($KICK.auto.kmh.1 - $KICK.auto.kmh.0));
    if (kink || (square > 0.9945 && X.steer_held >= ms)) { start_kick(c, steer, best, $KICK.auto.frames, $KICK.auto.rear, spd); X.auto_side = steer; }
  }
  let way = heading((*c).vel.x, (*c).vel.z); var way_rate = 0.0;
  if (X.has_path != 0.0) { var d = way - X.path_was; if (d > PI) { d -= 2.0 * PI; } if (d < -PI) { d += 2.0 * PI; } way_rate = d * 1000.0; }
  X.path_was = way; X.has_path = 1.0;
  if (X.kick_left > 0.0) {
    if (contacts >= 2.0 && gl > 0.0) { turn_toward(c, gu, slip, X.kick_deg, X.kick_side); }
    X.kick_left -= 1.0;
    if (X.kick_left == 0.0 && contacts >= 2.0 && abs(up.y) > 0.9) { (*c).ang += up * (way_rate - dot((*c).ang, up)); }
  }
  v = (*c).vel; w = (*c).ang;
  if (X.neo != 0.0 && (contacts == 0.0 || (X.kick_left == 0.0 && (deg < $SLIDE_TECH.neo.end.0 || deg > $SLIDE_TECH.neo.end.1)))) { X.neo = 0.0; }
  let slip_was = select(deg, X.slip_was, X.has_slip != 0.0); X.slip_was = deg; X.has_slip = 1.0;
  X.slip_rate += ((deg - slip_was) * 1000.0 - X.slip_rate) * 0.02;
  if (gas && contacts > 0.0 && fwd > 0.0 && spd > 5.0 && (kinds.x + kinds.y + kinds.z > 0.0 || X.neo != 0.0)) {
    let calm = 1.0 - smooth1((abs(X.slip_rate) * PI / 180.0 - $SLIDE_TECH.slipRate.0) / ($SLIDE_TECH.slipRate.1 - $SLIDE_TECH.slipRate.0));
    let spin = 1.0 - smooth1((abs(dot(w, up)) - $SLIDE_TECH.speed.yaw.0) / ($SLIDE_TECH.speed.yaw.1 - $SLIDE_TECH.speed.yaw.0));
    var kw = 0.0;
    if (kinds.y > 0.0) { kw += kinds.y / 4.0 * window(deg / lerp_table(18u, kmh), $SLIDE_TECH.speed.window.0, $SLIDE_TECH.speed.window.1, $SLIDE_TECH.speed.window.2, $SLIDE_TECH.speed.window.3) * smooth1((kmh - $SLIDE_TECH.speed.low.kmh.0) / ($SLIDE_TECH.speed.low.kmh.1 - $SLIDE_TECH.speed.low.kmh.0)); }
    if (kinds.z > 0.0) { kw += kinds.z / 4.0 * window(deg / lerp_table(19u, kmh), $SLIDE_TECH.speed.window.0, $SLIDE_TECH.speed.window.1, $SLIDE_TECH.speed.window.2, $SLIDE_TECH.speed.window.3) * smooth1((kmh - $SLIDE_TECH.speed.road.kmh.0) / ($SLIDE_TECH.speed.road.kmh.1 - $SLIDE_TECH.speed.road.kmh.0)); }
    if (kw > 0.0) { X.ss_keep = kw; X.ss_gap = 0.0; }
    else if (kinds.y + kinds.z > 0.0 && X.ss_gap < $SLIDE_TECH.speed.hold && deg < best * $SLIDE_TECH.speed.window.0) { kw = X.ss_keep; X.ss_gap += 1.0; }
    else { X.ss_gap = $SLIDE_TECH.speed.hold; }
    let ks = (kinds.x / 4.0 * window(deg, $SLIDE_TECH.speed.ice.slip.0, $SLIDE_TECH.speed.ice.slip.1, $SLIDE_TECH.speed.ice.slip.2, $SLIDE_TECH.speed.ice.slip.3) * smooth1((kmh - $SLIDE_TECH.speed.ice.kmh.0) / ($SLIDE_TECH.speed.ice.kmh.1 - $SLIDE_TECH.speed.ice.kmh.0)) * calm + kw) * spin;
    let kn = select(0.0, $SLIDE_TECH.neo.k * smooth1((kmh - $SLIDE_TECH.neo.kmh.0) / ($SLIDE_TECH.neo.kmh.1 - $SLIDE_TECH.neo.kmh.0)), X.neo != 0.0);
    let k = max(ks, kn);
    if (k > 0.0) {
      let sp = length(v); let past = spd - $v(car, topSpeed);
      let over = select(0.0, $v(car, topDrag) * select(1.0, 1.0 - loose_wheels / contacts, $v(car, loose) != 0.0) * past * past, $v(car, topSpeed) != 0.0 && past > 0.0);
      let net = straight * INV_MASS * 1000.0 * keep + launch_a + expo_a - ($SLIDE_TECH.damp + roll) * spd - over;
      let gain = select((1.0 + k) * net, (sp - length(X.last_v)) * 1000.0 + $G * v.y / spd, X.has_last != 0.0);
      let push = min(1.0, k / $SLIDE_TECH.full) * clamp((1.0 + k) * max(0.0, net) - gain, 0.0, $SLIDE_TECH.cap);
      if (push > 0.0 && sp > 1.0) { v *= 1.0 + push * DT / sp; }
    }
  }

  // Steering help and slides settling.
  if (ease > 0.0 && loose_wheels >= 2.0) { w += up * ((caught - dot(w, up)) * $SLIDE.pull * ease * (loose_wheels / 4.0)); }
  var settle = 0.0; var align = 0.0; var d_help = 0.0; var d_cap = 0.0; let yaw0 = dot(w, up);
  for (var u = 0u; u < 9u; u++) {
    if (on[u] == 0.0) { continue; }
    let q = on[u] / 4.0;
    settle += $s(u, settle) * q; align += $s(u, align) * q;
    d_help += (steer * $s(u, help0) - yaw0) * $s(u, help1) * q;
    if ($s(u, capMax) != 0.0) { let x = sgn(slip) * max(0.0, side - $s(u, capFrom)); d_cap += $s(u, capMax) * tanh($s(u, capSelf) * x / $s(u, capMax)) * $s(u, capPull) * q; }
  }
  if (steer != 0.0 && contacts > 0.0 && spd > 5.0) { w += up * d_help; }
  if (steer != 0.0 && !counter && contacts > 0.0 && spd > $SLIDE.minSpeed) { w += up * d_cap; }
  if (steer == 0.0 || counter) {
    w -= up * (dot(w, up) * settle);
    if (align != 0.0 && spd > 1.0 && side < 1.4) { v = spin_about(v, up, -sgn(slip) * min(side, align * sine(side) * DT)); }
  }

  // Weaker engine and brakes.
  if (X.has_last != 0.0 && contacts > 0.0) {
    let gain = fwd - dot(X.last_v, f); var cut = 0.0;
    if (gas && gain > 0.0 && gain < 0.05) { cut = gain * (1.0 - keep); }
    else if (braking && fwd > 0.0 && gain < 0.0 && gain > -0.2) {
      for (var u = 0u; u < 9u; u++) { if (on[u] > 0.0) { cut += gain * ($s(u, brake) / kf($vAt(car, grip0) + u + 1u) + select(0.0, $s(u, studBrake), help != 1.0)) * on[u] / 4.0; } }
    }
    v -= f * cut;
  }
  let firm = select(1.0, 1.0 - loose_wheels / max(1.0, contacts), $v(car, loose) != 0.0 && contacts > 0.0); let past = spd - $v(car, topSpeed);
  if ($v(car, topSpeed) != 0.0 && past > 0.0 && firm > 0.0) { v *= 1.0 - min(spd, $v(car, topDrag) * firm * past * past * DT) / spd; }
  if ($v(car, air) > 1.0 && contacts == 0.0 && X.air > $AIR.after && X.reactor_left == 0.0) { w += up * ((steer * $AIR.yaw - dot(w, up)) * $AIR.pull * ($v(car, air) - 1.0)); }
  if ($v(car, flight) != 0.0 && contacts == 0.0) {
    let pitch = dot(w, left);
    w += left * ((clamp(pitch, -$FLIGHT.pitchMax, $FLIGHT.pitchMax) - pitch) * $FLIGHT.pull) - f * (dot(w, f) * $FLIGHT.roll);
  }

  // Water.
  if (X.water_guard > 0.0) { X.water_guard -= 1.0; }
  let under = p.y - $WATER.under; (*c).vel = v; (*c).ang = w;
  if (zoned.water != 0u && W[zoned.water] == 26u) {
    let level = wf(zoned.water + 8u); let along = length(v.xz); let fall = -v.y;
    if (X.over_water != 0.0 && under <= level && fall > 0.0 && X.water_guard == 0.0 && along >= $WATER.bounce.minSpeed && fall <= $WATER.bounce.maxSlope * along && up.y >= $WATER.bounce.upright) {
      v = vec3f(v.x * $WATER.bounce.keep, max($WATER.bounce.rebound * fall, $WATER.bounce.minUp), v.z * $WATER.bounce.keep);
      let turn = up * dot(w, up); w = (w - turn) * $WATER.bounce.calm + turn;
      X.water_guard = $WATER.bounce.guard; X.skim = $WATER.bounce.contact;
      (*c).vel = v; (*c).ang = w;
    }
    if (X.skim > 0.0) {
      if (under > level + $WATER.bounce.touch) { X.skim = 0.0; }
      else {
        X.skim -= 1.0;
        if (steer != 0.0) { let a = steer * $WATER.bounce.steer * DT; (*c).vel = spin_about((*c).vel, vec3f(0.0, 1.0, 0.0), a); turn_body(c, vec3f(0.0, 1.0, 0.0), a); v = (*c).vel; w = (*c).ang; }
      }
    }
    X.over_water = select(0.0, 1.0, under > level);
  } else { X.over_water = 1.0; X.skim = 0.0; }
  if (zoned.water != 0u) {
    let o = select($waters + 8u, $waters, W[zoned.water] == 26u); let k = clamp((wf(zoned.water + 8u) - under) / kf(o + 6u), 0.0, 1.0);
    if (k > 0.0) {
      let sp = length(v);
      if (sp > 0.01) { v *= 1.0 - min(sp, k * (kf(o) * sp + kf(o + 1u) * sp * sp) * DT) / sp; }
      if (gas && X.has_last != 0.0 && contacts > 0.0) { let gain = fwd - dot(X.last_v, f); if (gain > 0.0 && gain < 0.05) { v -= f * (gain * kf(o + 2u) * k); } }
      if (kf(o + 3u) != 0.0) { v.y = v.y * (1.0 - kf(o + 4u) * k * DT) + kf(o + 3u) * k * DT; }
      if (kf(o + 5u) != 0.0 && up.y < 0.95) { let n = length(up.xz); w += vec3f(-up.z, 0.0, up.x) * (kf(o + 5u) * k * DT / select(n, 1.0, n == 0.0)); }
    }
  }

  if (W[5] != 0u) {
    let m = magnet_near(p, up);
    if (m.w < 1e8) {
      let k = 1.0 - smooth1((m.w - $MAGNET.full) / ($MAGNET.reach - $MAGNET.full)); let a = $G * k * DT;
      v += vec3f(0.0, a, 0.0) - m.xyz * (a * $MAGNET.pull);
      let hold = $MAGNET.hold * k * select(select(0.0, 0.25, contacts < 4.0), 1.0, contacts == 0.0);
      if (hold > 0.0) {
        let x = cross(up, m.xyz); let sn = length(x); let q = select(0.0, heading(sn, dot(up, m.xyz)) * $MAGNET.level / max(sn, 1e-9), sn > 1e-6);
        w += (x * q - (w - m.xyz * dot(w, m.xyz))) * hold;
      }
    }
  }

  if (X.reactor_left > 0.0) {
    X.reactor_left -= 1.0;
    let o = $reactor + u32(X.reactor) * 4u; let fade = min(1.0, X.reactor_left / kf(o + 1u)); let lift = kf(o + 2u); let press = kf(o + 3u);
    let aired = select(0.0, smooth1((X.air - $REACTOR_AIR.from) / ($REACTOR_AIR.full - $REACTOR_AIR.from)) * fade, contacts == 0.0);
    if (gas) {
      if (lift > 0.0) { v.y += lift * aired * DT; }
      else if (contacts > 0.0 && gl > 0.0) { v -= gu * (press * fade * DT); } else { v.y -= press * fade * DT; }
      if (aired > 0.0) {
        v += f * (select($REACTOR_AIR.thrust.0, $REACTOR_AIR.thrust.1, X.reactor > 2.0) * aired * DT);
        if (lift > 0.0 && w.z * f.x - w.x * f.z < 0.0) { w -= left * (dot(w, left) * $REACTOR_AIR.nose * aired); }
      }
    }
    if (contacts == 0.0 && X.air > $AIR.after) { w += up * ((steer * $REACTOR_AIR.yaw - dot(w, up)) * $REACTOR_AIR.pull * fade); }
  }

  // Plastic throws the car back.
  if (X.bounce_wait > 0.0) { X.bounce_wait -= 1.0; }
  if (X.chain_left > 0.0) { X.chain_left = select(X.chain_left - 1.0, 0.0, contacts >= 3.0); }
  if (X.steady > 0.0) { X.steady -= 1.0; w *= $BOUNCE.calm; }
  if (X.has_last != 0.0 && X.just_reset == 0.0 && !moved) {
    let dv = v - X.last_v; let d = length(dv);
    var judged = false;
    if (d > $BOUNCE.hit && X.hit_frames < $BOUNCE.window) {
      if (X.hit_frames == 0.0) { X.hit_s = dv; X.hit_v = X.last_v; } else { X.hit_s += dv; }
      X.hit_frames += 1.0; X.hit_quiet = 0.0;
      judged = true;
    } else if (X.hit_frames > 0.0 && d <= $BOUNCE.hit && X.hit_quiet < $BOUNCE.gap && X.hit_frames < $BOUNCE.window) { X.hit_s += dv; X.hit_quiet += 1.0; }
    else if (X.hit_frames > 0.0) { X.hit_frames = 0.0; judged = true; }
    if (judged && X.bounce_wait == 0.0 && W[6] != 0u) {
      let m = length(X.hit_s);
      if (m >= 1e-6) {
        let n = plastic_normal(p, X.hit_s / m, up);
        if (n.w != 0.0) {
          if (X.hit_frames > 0.0) { w *= $BOUNCE.grip; }
          else {
            let into = -dot(X.hit_v, n.xyz);
            if (into > $BOUNCE.minInto && dot(X.hit_s, n.xyz) > $BOUNCE.share * into) {
              X.chain_level = select(1.0, X.chain_level * $BOUNCE.fade, X.chain_left > 0.0); X.chain_left = $BOUNCE.chain;
              v = X.hit_v + n.xyz * (into + (into * $BOUNCE.restitution + $BOUNCE.pop) * X.chain_level);
              w = vec3f(0.0); X.steady = $BOUNCE.steady; X.bounce_wait = $BOUNCE.cooldown;
            }
          }
        }
      }
    }
  }
  X.just_reset = 0.0;
  if (X.no_grip > 0.0) { X.no_grip -= 1.0; }
  if (X.boost_left > 0.0) { X.boost_left -= 1.0; let o = $turbo + u32(X.boost) * 3u; v += f * (kf(o) * 2.0 * (X.boost_left / kf(o + 1u)) * DT); }
  if (zoned.plate > 0.0 && contacts > 0.0) { v += f * (zoned.plate * DT); }
  (*c).vel = v; (*c).ang = w;
  X.last_p = p; X.last_v = v; X.has_last = 1.0; X.yaw_was = dot(w, up); X.has_yaw = 1.0;
}
`;var It=[["quat_was",4],["grip",4],["wet",4],["ice",4],["mud",4],["inside",8],["holds",8],["last_p",3],["last_v",3],["hit_s",3],["hit_v",3],..."has_last has_yaw has_wall has_path has_slip has_state vehicle cp_vehicle last_cp hit_frames hit_quiet reactor reactor_left boost boost_left slow slow_tick no_engine no_brake no_steer cruise fragile pulse just_reset no_grip speed_was bounce_wait steady chain_left chain_level air landing bug bug_v catch_ramp grip_ramp grip_side grip_idle kick_left kick_frames kick_rear kick_side kick_deg want want_side ctl_frames steer_was steer_held steer_gap neo_armed neo_at neo_side brake_at down_raw tap_side no_brake_left can_neo can_tap tap_v tap_at down_was auto_side path_was ss_gap ss_keep neo wall_h wall_rate ice_spin ice_side yaw_was slip_was slip_rate water_guard over_water skim".split(" ").map(n=>[n])],tt={},kr=0;for(let[n,e=1]of It)tt[n]=kr,kr+=e;var Er=kr,As={1:"f32",3:"vec3f",4:"vec4f",8:"array<f32, 8>"},Ht=["Stadium","Snow","Rally","Desert"],qt=["Turbo","Super","Ultra"],Ir=["ReactorUp","ReactorDown","Reactor2Up","Reactor2Down"],vs=[...qt,"Roulette",...Ir,"ReactorOriented","Reactor2Oriented","Slow","Reset","ResetWheels","NoGrip","NoEngine","NoBrake","NoSteer","Cruise","Fragile","Bumper","Bumper2","CarSnow","CarRally","CarDesert","CarStadium","Water","Shallow"];function pn(n,e,t){let r=new Float32Array(Er),s=(i,...u)=>u.forEach((c,f)=>r[tt[i]+f]=Number(c??0)),a=e;s("grip",...[0,1,2,3].map(i=>t[i]/3));for(let i of["wet","ice","mud"])s(i,...a.tyres.map(u=>u[i]));[...a.inside].slice(0,8).forEach((i,u)=>{r[tt.inside+u]=i+1,r[tt.holds+u]=qt.indexOf(a.holds?.[i])+1}),a.last&&(s("last_p",a.last.x,a.last.y,a.last.z),s("last_v",a.last.vx,a.last.vy,a.last.vz),s("has_last",1)),a.hit&&(s("hit_s",a.hit.sx,a.hit.sy,a.hit.sz),s("hit_v",a.hit.vx,a.hit.vy,a.hit.vz),s("hit_frames",a.hit.frames),s("hit_quiet",a.hit.quiet));let o=(i,u,c)=>a[u]!=null&&(s(i,a[u]),s(c,1));o("yaw_was","yawWas","has_yaw"),o("wall_h","wallH","has_wall"),o("path_was","pathWas","has_path"),o("slip_was","slipWas","has_slip"),s("has_state",a.lastState?1:0),s("vehicle",__tasMath.max(0,Ht.indexOf(a.vehicle))),s("cp_vehicle",__tasMath.max(0,Ht.indexOf(a.cpVehicle))),a.reactor&&s("reactor",1+Ir.findIndex(i=>n.REACTOR[i].level===a.reactor.level&&n.REACTOR[i].dir===a.reactor.dir)),a.boost&&s("boost",1+qt.findIndex(i=>n.TURBO[i].accel===a.boost.accel)),a.kickWant&&(s("want",a.kickWant.neo?1:2),s("want_side",a.kickWant.side));let l={no_grip:"noGripLeft",speed_was:"speed",pulse:"pulseReset",over_water:"overWater"};for(let[i,u=1]of It){let c=l[i]??i.replace(/_(\w)/g,(f,h)=>h.toUpperCase());u===1&&!/^(has_|vehicle|cp_vehicle|reactor$|boost$|want|hit_|yaw_was|wall_h|path_was|slip_was)/.test(i)&&s(i,a[c])}return r}var se=(n,e=0)=>n==null?e:Number(n),Ge=(n,e=0)=>t=>se(t?.[n],e),Mt=(n,e=0)=>Object.fromEntries(n.split(" ").map(t=>[t,Ge(t,e)])),Es={...Mt("gripFront gripRear brakeGrip launch launchUntil bounce settle align drag studBrake engine brake roll slide loose yawAcc"),loadCap:Ge("loadCap",1),icy:(n,e,t)=>n?.ice||t===7?1:0,capFrom:n=>se(n?.cap?.from),capSelf:n=>se(n?.cap?.self),capMax:n=>se(n?.cap?.max),capPull:n=>se(n?.cap?.pull),expoPush:n=>se(n?.expo?.push),expoScale:n=>se(n?.expo?.scale,1),expoMax:n=>se(n?.expo?.max),expoPeak:n=>se(n?.expo?.peak),expoEnd:n=>se(n?.expo?.end),turns:n=>n?.turn?n.turnFree?2:1:0,level0:n=>se(n?.turnLevel?.[0],3),level1:n=>se(n?.turnLevel?.[1],8),help0:n=>se(n?.steerHelp?.[0]),help1:n=>se(n?.steerHelp?.[1])},Is={is:n=>n?1:0,...Mt("yaw pull spin align loss stick follow followCurve aimSteer angle capPull selfPull self lift"),from:Ge("from",1),followMax:Ge("followMax",1e9),aim0:n=>se(n?.aim?.[0]),aim1:n=>se(n?.aim?.[1]),lip0:n=>se(n?.lip?.[0]),lip1:n=>se(n?.lip?.[1]),...Mt("selfMax curve capCurve",1)},Ms={...Mt("soak freeze ice dry thaw mud mudCap wetMud wear wetLoss iceLoss mudLoss wetRoll"),dryMax:Ge("dryMax",1e9),wetLossRear:Ge("wetLossRear",-1),wetCurveRear:Ge("wetCurveRear",1),slick:n=>n?.slick?1:0},ln=(n,e=0)=>Object.fromEntries(n.split(" ").map(t=>[t,r=>se(r?.susp?.[t],e)])),Ss={iceAssist:Ge("iceAssist",1),...Mt("loose topSpeed topDrag flight"),air:Ge("air",1),soft:n=>n?.susp?1:0,...ln("rest bump bumpDamp"),...ln("stiff damp roll",1),stop:n=>se(n?.susp?.stop,-1e9),dampIn:n=>se(n?.susp?.dampIn??n?.susp?.damp,1),ices:n=>(n?.ices??[]).reduce((e,t)=>e|1<<t,0),shed:(n,e,t)=>se(e.TYRES.shed[Ht[t]],1),...Object.fromEntries(Array.from({length:9},(n,e)=>[`grip${e}`,t=>se(t?.grip?.[e],1)])),...Object.fromEntries(Array.from({length:9},(n,e)=>[`rear${e}`,t=>se((t?.rearGrip??t?.grip)?.[e],1)])),...Object.fromEntries([0,1,2].flatMap(n=>[[`until${n}`,e=>se(e?.accel?.[n]?.[0],-1)],[`times${n}`,e=>se(e?.accel?.[n]?.[1],1)]]))},Ts=n=>Object.values(n.TYRES.table).find(e=>e.slick)?.slick,Mr={s:{row:Es,rows:9,get:(n,e)=>n.SURFACES[e]},i:{row:Is,rows:11,get:(n,e)=>e<9?n.SURFACES[e]?.ice:e===9?n.NOGRIP.ice:Ts(n)},t:{row:Ms,rows:12,get:(n,e)=>e<8?n.TYRES.table[e]:n.TYRES.table[e<10?"road":e===10?"air":"water"]},v:{row:Ss,rows:4,get:(n,e)=>n.VEHICLES[Ht[e]]}},Rs=20,un=2048,Ar=new Map,Oe={},dn=0,ct=n=>(dn+=n)-n,cn=(n,e)=>{let t=Ar.get(n);return t||Ar.set(n,t={at:ct(1)}),e!=null&&(t.or=Number(e)),`K[${t.at>>2}][${t.at&3}]`},Fs=on.replace(/\$3([A-Z_]+(?:\.\w+)*)/g,(n,e)=>`vec3f(${[0,1,2].map(t=>cn(`${e}.${t}`)).join(", ")})`).replace(/\$([A-Z][A-Z_]*(?:\.\w+)*)(?:\?([\d.]+(?:e\d+)?))?/g,(n,e,t)=>cn(e,t));for(let[n,e]of Object.entries(Mr))Oe[n]=ct(e.rows*Object.keys(e.row).length);Object.assign(Oe,{turbo:ct(12),reactor:ct(20),waters:ct(16),tables:ct(Rs*2)});var $s=dn,fn=(n,e,t)=>{let r=Object.keys(Mr[n].row),s=r.indexOf(t);if(s<0)throw new Error(`fx.wgsl: no ${t} in ${n}`);return`${Oe[n]+s}u + u32(${e}) * ${r.length}u`},Xs=`struct Fx { ${It.map(([n,e=1])=>`${n}: ${As[e]}`).join(", ")} }
`+Fs.replace(/\$([sitv])At\(([^,]+), (\w+)\)/g,(n,e,t,r)=>`(${fn(e,t,r)})`).replace(/\$([sitv])\(([^,]+), (\w+)\)/g,(n,e,t,r)=>`kf(${fn(e,t,r)})`).replace(/\$(turbo|reactor|waters|tables)\b/g,(n,e)=>`${Oe[e]}u`)+`
fn load_fx(o: u32) {
${It.map(([n,e=1])=>hn(n,e).map(([t,r])=>`X.${t} = cars[o + ${r}u];`).join(" ")).join(`
`)}
}
fn store_fx(o: u32) {
${It.map(([n,e=1])=>hn(n,e).map(([t,r])=>`cars[o + ${r}u] = X.${t};`).join(" ")).join(`
`)}
}
`;function hn(n,e){return Array.from({length:e},(t,r)=>[e===1?n:`${n}[${r}]`,tt[n]+r])}function Ps(n){let e=new Float32Array(un);for(let[s,a]of Ar){let o=s.split(".").reduce((l,i)=>l?.[i],n)??a.or;if(typeof o!="number"||!Number.isFinite(o))throw new Error("Better Editor has no "+s);e[a.at]=o}for(let[s,a]of Object.entries(Mr)){let o=Object.values(a.row);for(let l=0;l<a.rows;l++)o.forEach((i,u)=>e[Oe[s]+l*o.length+u]=i(a.get(n,l),n,l))}qt.forEach((s,a)=>e.set([n.TURBO[s].accel,n.TURBO[s].frames,se(n.TURBO[s].push)],Oe.turbo+(a+1)*3)),Ir.forEach((s,a)=>e.set([n.REACTOR[s].frames,n.REACTOR[s].fade,se(n.REACTOR[s].lift),se(n.REACTOR[s].press)],Oe.reactor+(a+1)*4)),[n.WATER.deep,n.WATER.shallow].forEach((s,a)=>e.set([s.lin,s.quad,s.engine,s.lift,s.sink,s.right,s.depth],Oe.waters+a*8));let t=$s,r=(s,a)=>{if(a){if(t+a.length*2>un)throw new Error("Better Editor has too many numbers");e.set([t,a.length],Oe.tables+s*2),e.set(a.flat(),t),t+=a.length*2}};return n.SURFACES.forEach((s,a)=>a<9&&(r(a,s.turn),r(a+9,s.turnFree))),r(18,n.SLIDE_TECH.speed.low.best),r(19,n.SLIDE_TECH.speed.road.best),e}var vr=class{u=new Uint32Array(65536);f=new Float32Array(this.u.buffer);n=0;room(e){if(this.n+e>this.u.length){let t=new Uint32Array(__tasMath.max(this.u.length*2,this.n+e));t.set(this.u),this.u=t,this.f=new Float32Array(t.buffer)}return(this.n+=e)-e}ints(e){let t=this.room(e.length);return this.u.set(e,t),t}floats(e){let t=this.room(e.length);return this.f.set(e,t),t}},mn=5e4;function bn(n,e,t,r,s){let a=Ps(n),o=new vr,l=[];o.room(16);let i=__tasMath.round(t[1]/5e5),u=E=>[__tasMath.floor(E/1e10)-mn-i,__tasMath.floor(E%1e10/1e5)-5e3+i*1e5,E%1e5-mn],c=new Set,f=new Set,h=__tasMath.ceil(r/20),m=(E,P,U)=>((E&65535)*65536+(U&65535))*1048576+(P&1048575);for(let E=0;E+2<t.length;E+=3){let[P,U,M]=[0,1,2].map(I=>__tasMath.floor(t[E+I]/20));if(!f.has(m(P,U,M))){f.add(m(P,U,M));for(let I=-h;I<=h;I++)for(let C=-h;C<=h;C++)for(let T=-h;T<=h;T++)c.add(m(P+I,U+C,M+T))}}let y=(E,P,U)=>c.has(m(E>>2,P>>2,U>>2)),d=new Map;for(let[E,P]of e.cells){let[U,M,I]=u(E);if(!y(U,M,I))continue;if(P.length>48)throw new Error("Too many blocks in one place");let C=!!P.over,T=[(C?1:0)|(P.stock?2:0)];for(let F of P){let G=0,X=0,L=0,N=0;if(F.r){let H=F.r.byCell?.get(E)??F.r.boxes,Q=F.r.M;if(X=H.length,X){G=o.floats([F.r.x-U*5,F.r.y-M*5,F.r.z-I*5,Q[0],Q[3],Q[6],Q[1],Q[4],Q[7],Q[2],Q[5],Q[8]]);for(let[V,Z,le]of H)o.floats([...V,...Z]),o.ints([le??2])}}if(C){if(typeof P.over.get!="function"||!n.overTris)throw new Error("This version of Better Editor is not known");let H=Array.from(n.overTris(P,F,U,M,I),(Q,V)=>Q-[U,M,I][V%3]*5);N=H.length/9,L=o.floats(H)}T.push(F.u==null?0:F.u+1,G,X,L,N)}l.push([1,U,M,I,o.ints(T),P.length])}let x=(E,P)=>{if(!P?.tris.length)return 0;for(let[U,M]of P.cells){let[I,C,T]=u(U);if(E===3?![...Array(64)].some((G,X)=>y(I,(X-32)*4,T)):!y(I,C,T))continue;let F=M.map(G=>{let X=`${E} ${G}`;return d.has(X)||d.set(X,o.floats(Array.from({length:9},(L,N)=>P.tris[G*9+N]))),d.get(X)});l.push([E,I,C,T,o.ints(F),F.length])}return 1},p=x(2,e.walls),_=x(4,e.mags);x(3,e.tops);let k=e.zones,b=o.room(k.length*52),w=new Map;k.forEach((E,P)=>{let U=b+P*52,M=vs.indexOf(E.type)+1,I=E.deck;if(!M)return;o.u[U]=M,o.u[U+1]=(E.hold?1:0)|(E.obb?2:0)|(I?4:0),o.f.set([...E.min,...E.max,se(E.surface),...E.centre,...E.fwd,...E.right,...E.up,se(I?.height)],U+2),E.obb&&o.f.set([...E.obb.c,...E.obb.A.flat(),...E.obb.h],U+22),I&&o.f.set([...I.base,...I.min,...I.max,...I.obb?.h??[0,0,0]],U+37);let C=[0,1,2].map(F=>__tasMath.floor((E.min[F]-4)/20)),T=[0,1,2].map(F=>__tasMath.floor((__tasMath.max(E.max[F],F===1?se(E.surface,-1e9):-1e9)+4)/20));for(let F=C[0];F<=T[0];F++)for(let G=C[1];G<=T[1];G++)for(let X=C[2];X<=T[2];X++){let L=m(F,G,X);if(!c.has(L))continue;let N=w.get(L);N?N.l.push(P):w.set(L,{at:[F,G,X],l:[P]})}});for(let{at:E,l:P}of w.values())l.push([5,...E,o.ints(P),P.length]);let g=o.room(s.length*2);s.forEach((E,P)=>{let U=o.n;for(let M of E)o.floats([...M.c,M.u[0],M.u[1],M.u[2],M.u[3],M.u[4],M.u[5],M.u[6],M.u[7],M.u[8],...M.h]);o.u[g+P*2]=U,o.u[g+P*2+1]=E.length});let A=64;for(;A<l.length*2;)A*=2;let v=A*4,$=new Uint32Array(o.n+v),R=o.u.subarray(16,o.n);$.set(R,16+v);let z=E=>E+v;for(let[E,,,,P,U]of l)if(E===1)for(let M=0;M<U;M++)for(let I of[1,3])$[z(P)+1+M*5+I]+=v;else if(E<5)for(let M=0;M<U;M++)$[z(P)+M]+=v;for(let E=0;E<s.length;E++)$[z(g)+E*2]+=v;$.set([A-1,0,z(b),z(g),s.length,_,p],0);for(let[E,P,U,M,I,C]of l){let T=(P&65535|M<<16)>>>0,F=(U&65535|E<<16)>>>0,G=(__tasMath.imul(T,2654435761)^__tasMath.imul(F,2246822519))>>>0;G=(G^G>>>15)&A-1;let X=0;for(;$[16+G*4+1];)if(G=G+1&A-1,++X>62)throw new Error("The track\u2019s blocks are packed too close");$.set([T,F,z(I),C],16+G*4)}return{words:$,numbers:a}}var Ee=136+Er,O={POS:0,STEER:3,QUAT:4,VEL:8,SPEED:11,ANG:12,AIR:15,SUSP:16,LAND:20,WHEELS:21,RESET_HELD:22,FINISHED:23,RESPAWN:24,HAS_RESPAWN:31,FRAME:32,CHECKPOINT:33,MANIFOLDS:34,CONTACTS:40},Cs=12;var ft=24;function St(n,e,t){let r=new Float32Array(n),s=new Int32Array(n),a=new Uint8Array(n),o=e>>2,l=s[o+9]>>2,i=s[o+8]>>2,u=s[i+36];for(let c=0;c<3;c++)t[O.POS+c]=r[l+13+c],t[O.VEL+c]=r[l+78+c],t[O.ANG+c]=r[l+82+c];t[O.WHEELS]=0;for(let c=0;c<4;c++)t[O.QUAT+c]=r[o+35+c],t[O.SUSP+c]=r[u+c*284+32>>2],a[u+c*284+84]&&(t[O.WHEELS]+=1<<c);t[O.STEER]=r[o+39],t[O.SPEED]=r[i+28],t[O.AIR]=r[o+40],t[O.LAND]=r[o+41],t[O.RESET_HELD]=a[e+184],t[O.FINISHED]=s[o+42]!==-1?1:0}function Kt(n,e,t){let r=__tasMath.round(n*2),s=__tasMath.round(e*2),a=__tasMath.round(t*2);return(__tasMath.imul(r,73856093)^__tasMath.imul(s,19349663)^__tasMath.imul(a,83492791))&8388607}function Us(n,e){let t=(u,c)=>n[e+u*4+c],r=[0,0,0,0],s=t(0,0)+t(1,1)+t(2,2);if(s>0){let u=__tasMath.sqrt(s+1)*2;return[(t(2,1)-t(1,2))/u,(t(0,2)-t(2,0))/u,(t(1,0)-t(0,1))/u,u/4]}let a=t(0,0)>t(1,1)?t(0,0)>t(2,2)?0:2:t(1,1)>t(2,2)?1:2,o=(a+1)%3,l=(a+2)%3,i=__tasMath.sqrt(1+t(a,a)-t(o,o)-t(l,l))*2;return r[a]=i/4,r[o]=(t(o,a)+t(a,o))/i,r[l]=(t(l,a)+t(a,l))/i,r[3]=(t(l,o)-t(o,l))/i,r}function Tt(n,e,t){let r=new Float32Array(n),s=new Int32Array(n),a=new Uint8Array(n),o=p=>r[p>>2],l=p=>s[p>>2],i=new Float32Array(Ee),u=l(e+36),c=l(e+32),f=l(c+144);for(let p=0;p<3;p++)i[O.POS+p]=o(u+52+p*4),i[O.VEL+p]=o(u+312+p*4),i[O.ANG+p]=o(u+328+p*4);for(let p=0;p<4;p++)i[O.QUAT+p]=o(e+140+p*4),i[O.SUSP+p]=o(f+p*284+32),a[f+p*284+84]&&(i[O.WHEELS]+=1<<p);t&&(i.set(pn(t.tables,t.state,[0,1,2,3].map(p=>o(f+p*284+228))),136),i.set(i.subarray(O.QUAT,O.QUAT+4),136+tt.quat_was),i.set(Us(r,u+4>>2),O.QUAT)),i[O.STEER]=o(e+156),i[O.SPEED]=o(c+112),i[O.AIR]=o(e+160),i[O.LAND]=o(e+164),i[O.RESET_HELD]=a[e+184],i[O.FINISHED]=l(e+168)!==-1?1:0,i[O.FRAME]=l(e+172),i[O.CHECKPOINT]=l(e+176);let h=l(e+180);if(h){for(let p=0;p<3;p++)i[O.RESPAWN+p]=o(h+p*4);for(let p=0;p<4;p++)i[O.RESPAWN+3+p]=o(h+16+p*4);i[O.HAS_RESPAWN]=1}let m=l(l(e+24)),y=l(m+12),d=l(m+20),x=0;for(let p=0;p<y&&x<2;p++){let _=l(d+p*4),k=l(_+748);if(k<=0||l(_+740)!==u)continue;let b=l(_+744);i[O.MANIFOLDS+x*2]=k,i[O.MANIFOLDS+x*2+1]=Kt(o(b+52),o(b+56),o(b+60));for(let w=0;w<k;w++){let g=_+4+w*184,A=O.CONTACTS+(x*4+w)*Cs;for(let v=0;v<3;v++)i[A+v]=o(g+v*4),i[A+4+v]=o(g+32+v*4),i[A+8+v]=o(g+64+v*4);i[A+3]=o(g+120),i[A+7]=o(g+124),i[A+11]=o(g+80)}x++}return i}var ie=.7071067811865476,Ls=[[0,0,0,1],[0,ie,0,ie],[0,1,0,0],[0,ie,0,-ie],[0,0,1,0],[ie,0,ie,0],[1,0,0,0],[ie,0,-ie,0],[0,0,-ie,ie],[.5,.5,-.5,.5],[ie,ie,0,0],[.5,.5,.5,-.5],[0,0,ie,ie],[.5,-.5,.5,.5],[ie,-ie,0,0],[.5,-.5,-.5,-.5],[ie,0,0,ie],[.5,.5,.5,.5],[0,ie,ie,0],[-.5,.5,.5,-.5],[-ie,0,0,ie],[-.5,-.5,.5,.5],[0,-ie,ie,0],[.5,-.5,.5,-.5]];function An(n,e,t,r,s){s[0]=1-2*(e*e+t*t),s[1]=2*(n*e-t*r),s[2]=2*(n*t+e*r),s[3]=2*(n*e+t*r),s[4]=1-2*(n*n+t*t),s[5]=2*(e*t-n*r),s[6]=2*(n*t-e*r),s[7]=2*(e*t+n*r),s[8]=1-2*(n*n+e*e)}var rt=48,K=new Float64Array(rt*9);for(let n=0;n<24;n++){let e=Ls[n],t=n*18;An(e[0],e[1],e[2],e[3],K.subarray(t,t+9));for(let s=t;s<t+9;s++)K[s]=__tasMath.round(K[s])+0;let r=n&4?-ie:ie;for(let s=t;s<t+9;s+=3)K[s+9]=K[s]*ie-K[s+2]*r,K[s+10]=K[s+1],K[s+11]=K[s]*r+K[s+2]*ie}var Xe=(n,e)=>e*8+n*2,Ve=n=>n>=0&&n<rt&&n%1===0,Bs=0,zs=1,vn=2,Te=16;function Sr(n){let e=__tasMath.fround(n);return e<=n?e:__tasMath.fround(n-(n<0?-n:n)*24e-8-1e-30)}function Tr(n){let e=__tasMath.fround(n);return e>=n?e:__tasMath.fround(n+(n<0?-n:n)*24e-8+1e-30)}var yn=(n,e,t)=>n*e+e*t+t*n;function $r(n,e,t,r){let s=new Int32Array(n);for(let _=0;_<n;_++)s[_]=_;let a=2*n-1,o=new Float32Array(a*6),l=new Int32Array(a*2),i=new Float64Array(n*3);for(let _=0;_<n*3;_++)i[_]=e[_]+t[_];let u=new Float64Array(Te*3),c=new Float64Array(Te*3),f=new Int32Array(Te),h=new Float64Array(Te),m=new Int32Array(Te),y=new Float64Array(6),d=[0,0,n,1],x=1,p=0;for(;d.length;){let _=d.pop(),k=d.pop(),b=d.pop(),w=d.pop();_>p&&(p=_);let g=1/0,A=1/0,v=1/0,$=-1/0,R=-1/0,z=-1/0;y[0]=y[1]=y[2]=1/0,y[3]=y[4]=y[5]=-1/0;for(let X=b;X<k;X++){let L=s[X]*3;e[L]<g&&(g=e[L]),e[L+1]<A&&(A=e[L+1]),e[L+2]<v&&(v=e[L+2]),t[L]>$&&($=t[L]),t[L+1]>R&&(R=t[L+1]),t[L+2]>z&&(z=t[L+2]);for(let N=0;N<3;N++){let H=i[L+N];H<y[N]&&(y[N]=H),H>y[N+3]&&(y[N+3]=H)}}let E=w*6;o[E]=Sr(g),o[E+1]=Sr(A),o[E+2]=Sr(v),o[E+3]=Tr($),o[E+4]=Tr(R),o[E+5]=Tr(z);let P=k-b;if(P<=r){l[w*2]=b,l[w*2+1]=P;continue}let U=1/0,M=-1,I=0,C=0,T=0;for(let X=1;X<3;X++)y[X+3]-y[X]>y[T+3]-y[T]&&(T=X);for(let X=0;X<3;X++){if(P>256&&X!==T)continue;let L=y[X+3]-y[X];if(!(L>0))continue;let N=Te/L,H=y[X];f.fill(0),u.fill(1/0),c.fill(-1/0);for(let Y=b;Y<k;Y++){let W=s[Y]*3,ae=(i[W+X]-H)*N|0;ae>=Te&&(ae=Te-1),f[ae]++;let de=ae*3;for(let he=0;he<3;he++)e[W+he]<u[de+he]&&(u[de+he]=e[W+he]),t[W+he]>c[de+he]&&(c[de+he]=t[W+he])}let Q=1/0,V=1/0,Z=1/0,le=-1/0,fe=-1/0,te=-1/0,D=0;for(let Y=Te-1;Y>0;Y--){let W=Y*3;f[Y]&&(u[W]<Q&&(Q=u[W]),u[W+1]<V&&(V=u[W+1]),u[W+2]<Z&&(Z=u[W+2]),c[W]>le&&(le=c[W]),c[W+1]>fe&&(fe=c[W+1]),c[W+2]>te&&(te=c[W+2])),D+=f[Y],m[Y]=D,h[Y]=D?yn(le-Q,fe-V,te-Z):0}Q=V=Z=1/0,le=fe=te=-1/0,D=0;for(let Y=0;Y<Te-1;Y++){let W=Y*3;if(f[Y]&&(u[W]<Q&&(Q=u[W]),u[W+1]<V&&(V=u[W+1]),u[W+2]<Z&&(Z=u[W+2]),c[W]>le&&(le=c[W]),c[W+1]>fe&&(fe=c[W+1]),c[W+2]>te&&(te=c[W+2])),D+=f[Y],!D||!m[Y+1])continue;let ae=yn(le-Q,fe-V,te-Z)*D+h[Y+1]*m[Y+1];ae<U&&(U=ae,M=X,I=Y+1,C=N)}}let F=b;if(M>=0){let X=y[M],L=b,N=k-1;for(;L<=N;){let H=(i[s[L]*3+M]-X)*C|0;if(H>=Te&&(H=Te-1),H<I)L++;else{let Q=s[L];s[L]=s[N],s[N]=Q,N--}}F=L}(F<=b||F>=k)&&(F=b+k>>1);let G=x;x+=2,l[w*2]=G,l[w*2+1]=0,d.push(G,b,F,_+1,G+1,F,k,_+1)}return{box:o.slice(0,x*6),link:l.slice(0,x*2),order:s,nodes:x,depth:p}}function Ds(n,e,t){if(n.length!==108)return!1;for(let s=0;s<3;s++)if(!(t[s]>e[s]))return!1;let r=new Float64Array(6);for(let s=0;s<108;s+=9){let a=-1;for(let d=0;d<3;d++){let x=n[s+d],p=n[s+3+d],_=n[s+6+d];if(x!==e[d]&&x!==t[d]||p!==e[d]&&p!==t[d]||_!==e[d]&&_!==t[d])return!1;x===p&&p===_&&(a=d*2+(x===t[d]?1:0))}if(a<0)return!1;let o=n[s+3]-n[s],l=n[s+4]-n[s+1],i=n[s+5]-n[s+2],u=n[s+6]-n[s],c=n[s+7]-n[s+1],f=n[s+8]-n[s+2],h=l*f-i*c,m=i*u-o*f,y=o*c-l*u;r[a]+=(h*h+m*m+y*y)**.5/2}for(let s=0;s<3;s++){let a=(s+1)%3,o=(s+2)%3,l=(t[a]-e[a])*(t[o]-e[o]);for(let i=0;i<2;i++)if(!(r[s*2+i]>l*.999999&&r[s*2+i]<l*1.000001))return!1}return!0}function En(n,e,t,r){for(let s=0;s<e.length;s++){let a=e[s]*9,o=(r+s)*9;t[o]=n[a],t[o+1]=n[a+1],t[o+2]=n[a+2],t[o+3]=n[a+3]-n[a],t[o+4]=n[a+4]-n[a+1],t[o+5]=n[a+5]-n[a+2],t[o+6]=n[a+6]-n[a],t[o+7]=n[a+7]-n[a+1],t[o+8]=n[a+8]-n[a+2]}}function In(n,e){let t=new Float64Array(e*3),r=new Float64Array(e*3);for(let s=0;s<e;s++)for(let a=0;a<3;a++){let o=n[s*9+a],l=n[s*9+3+a],i=n[s*9+6+a];t[s*3+a]=o<l?o<i?o:i:l<i?l:i,r[s*3+a]=o>l?o>i?o:i:l>i?l:i}return{lo:t,hi:r}}var oe=new Float64Array(7),ce=new Float64Array(7),ht=-1,mt=n=>n>1e-30||n<-1e-30?1/n:1e30;function pt(n,e,t,r,s,a,o,l,i){let u=(n[e]-t)*a,c=(n[e+3]-t)*a;if(u>c){let m=u;u=c,c=m}let f=(n[e+1]-r)*o,h=(n[e+4]-r)*o;if(f>h){let m=f;f=h,h=m}if(f>u&&(u=f),h<c&&(c=h),f=(n[e+2]-s)*l,h=(n[e+5]-s)*l,f>h){let m=f;f=h,h=m}return f>u&&(u=f),h<c&&(c=h),u<=c&&c>0&&u<=i?u:1/0}function wn(n,e,t,r,s,a){let o=ce[0],l=ce[1],i=ce[2],u=ce[3],c=ce[4],f=ce[5],h=mt(u),m=mt(c),y=mt(f),d=ce[6];ht=-1;let x=pt(n,r*6,o,l,i,h,m,y,d);if(x>d)return;s[0]=r,a[0]=x;let p=1;for(;p>0;){if(p--,a[p]>d)continue;let _=s[p],k=e[_*2],b=e[_*2+1];if(b===0){let w=pt(n,k*6,o,l,i,h,m,y,d),g=pt(n,k*6+6,o,l,i,h,m,y,d);w<=d?g<=d&&g<w?(s[p]=k,a[p++]=w,s[p]=k+1,a[p++]=g):(g<=d&&(s[p]=k+1,a[p++]=g),s[p]=k,a[p++]=w):g<=d&&(s[p]=k+1,a[p++]=g);continue}for(let w=k,g=k+b;w<g;w++){let A=w*9,v=t[A+3],$=t[A+4],R=t[A+5],z=t[A+6],E=t[A+7],P=t[A+8],U=c*P-f*E,M=f*z-u*P,I=u*E-c*z,C=v*U+$*M+R*I;if(C===0)continue;let T=1/C,F=o-t[A],G=l-t[A+1],X=i-t[A+2],L=(F*U+G*M+X*I)*T;if(L<0||L>1)continue;let N=G*R-X*$,H=X*v-F*R,Q=F*$-G*v,V=(u*N+c*H+f*Q)*T;if(V<0||L+V>1)continue;let Z=(z*N+E*H+P*Q)*T;Z>0&&Z<=d&&(d=Z,ht=w)}}ce[6]=d}function gn(n,e,t,r,s){e*=9;let a=n[e+3],o=n[e+4],l=n[e+5],i=n[e+6],u=n[e+7],c=n[e+8],f=o*c-l*u,h=l*i-a*c,m=a*u-o*i,y=t*9,d=K[y]*f+K[y+1]*h+K[y+2]*m,x=K[y+3]*f+K[y+4]*h+K[y+5]*m,p=K[y+6]*f+K[y+7]*h+K[y+8]*m,_=(d*oe[3]+x*oe[4]+p*oe[5]>0?-1:1)/(d*d+x*x+p*p)**.5;r[s]=d*_,r[s+1]=x*_,r[s+2]=p*_}var Rt=class{constructor(e){this.kind=new Uint8Array(256);this.root=new Int32Array(256).fill(-1);this.turned=new Float64Array(256*rt*6);let t=performance.now(),r=[],s=0,a=0,o=0,l=new Float64Array(3),i=new Float64Array(3);for(let f of e){let h=f.id,m=f.vertices,y=m.length/9|0;if(!(h>=0&&h<256)||y===0)continue;l.fill(1/0),i.fill(-1/0);for(let _=0;_<y*9;_+=3)for(let k=0;k<3;k++)m[_+k]<l[k]&&(l[k]=m[_+k]),m[_+k]>i[k]&&(i[k]=m[_+k]);for(let _=0;_<rt;_++){let k=_*9,b=(h*rt+_)*6;for(let w=0;w<3;w++){let g=0,A=0;for(let v=0;v<3;v++){let $=K[k+w*3+v]*l[v],R=K[k+w*3+v]*i[v];g+=$<R?$:R,A+=$<R?R:$}this.turned[b+w]=g,this.turned[b+3+w]=A}}let{lo:d,hi:x}=In(m,y),p=$r(y,d,x,4);this.kind[h]=Ds(m,l,i)?vn:zs,this.root[h]=s,r.push({v:m,bvh:p}),s+=p.nodes,a+=y,p.depth>o&&(o=p.depth)}this.box=new Float32Array(s*6),this.link=new Int32Array(s*2),this.tri=new Float32Array(a*9);let u=0,c=0;for(let{v:f,bvh:h}of r){this.box.set(h.box,u*6);for(let m=0;m<h.nodes;m++){let y=h.link[m*2+1]>0;this.link[(u+m)*2]=h.link[m*2]+(y?c:u),this.link[(u+m)*2+1]=h.link[m*2+1]}En(f,h.order,this.tri,c),u+=h.nodes,c+=h.order.length}this.depth=o,this.triangles=a,this.bytes=this.box.byteLength+this.link.byteLength+this.tri.byteLength+this.turned.byteLength+256*5,this.buildMs=performance.now()-t}},xn=0,Rr=1,_n=2,kn=3,Fr=4,Os=2,Ft=class{#t;#s;#e;#r;#i;#a;#u;#n;#o;#c;#l;#f;#m;#h;#d;#b;constructor(e,t,r){let s=performance.now();this.#t=e,this.parts=t.length;let a=e.kind,o=e.turned,l=new Int32Array(t.length),i=0;for(let y=0;y<t.length;y++){let d=t[y],x=Xe(d.rot,d.axis);d.id>=0&&d.id<256&&a[d.id]!==Bs&&Ve(x)&&(l[i++]=y)}this.#s=i,this.#e=new Uint8Array(i),this.#r=new Uint8Array(i),this.#i=new Float32Array(i*3),this.#a=new Int32Array(i);let u=0;if(i>0){let y=new Float64Array(i*3),d=new Float64Array(i*3);for(let p=0;p<i;p++){let _=t[l[p]],k=(_.id*rt+Xe(_.rot,_.axis))*6,b=_.x*5,w=_.y*5,g=_.z*5;y[p*3]=b+o[k],y[p*3+1]=w+o[k+1],y[p*3+2]=g+o[k+2],d[p*3]=b+o[k+3],d[p*3+1]=w+o[k+4],d[p*3+2]=g+o[k+5]}let x=$r(i,y,d,Os);for(let p=0;p<i;p++){let _=l[x.order[p]],k=t[_];this.#e[p]=k.id,this.#r[p]=Xe(k.rot,k.axis),this.#i[p*3]=k.x*5,this.#i[p*3+1]=k.y*5,this.#i[p*3+2]=k.z*5,this.#a[p]=_}this.#u=x.box,this.#n=x.link,u=x.depth}else this.#u=new Float32Array(0),this.#n=new Int32Array(0);this.#o=new Float64Array(3);let c=0,f=r?.vertices,h=f?f.length/9|0:0;if(r&&f&&h>0){this.#o[0]=r.offset.x,this.#o[1]=r.offset.y,this.#o[2]=r.offset.z;let{lo:y,hi:d}=In(f,h),x=$r(h,y,d,4);this.#c=x.box,this.#l=x.link,this.#f=new Float32Array(h*9),En(f,x.order,this.#f,0),c=x.depth}else this.#c=new Float32Array(0),this.#l=new Int32Array(0),this.#f=new Float32Array(0);this.#m=new Int32Array(u*2+4),this.#h=new Float64Array(u*2+4);let m=e.depth>c?e.depth:c;this.#d=new Int32Array(m*2+4),this.#b=new Float64Array(m*2+4),this.bytes=this.#e.byteLength*2+this.#i.byteLength+this.#a.byteLength+this.#u.byteLength+this.#n.byteLength+this.#c.byteLength+this.#l.byteLength+this.#f.byteLength,this.buildMs=performance.now()-s}cast(e,t,r,s,a,o,l,i,u){return oe[0]=e,oe[1]=t,oe[2]=r,oe[3]=s,oe[4]=a,oe[5]=o,oe[6]=l,this.#p(i,0,u,0),oe[6]}castFan(e,t,r,s,a,o,l){let i=e[0],u=e[1],c=e[2],f=t[0],h=t[1],m=t[2],y=t[3],d=t[4],x=t[5],p=t[6],_=t[7],k=t[8],b=r.length/3|0;for(let w=0;w<b;w++){let g=r[w*3],A=r[w*3+1],v=r[w*3+2];oe[0]=i,oe[1]=u,oe[2]=c,oe[3]=f*g+h*A+m*v,oe[4]=y*g+d*A+x*v,oe[5]=p*g+_*A+k*v,oe[6]=typeof s=="number"?s:s[w],this.#p(o,w*3,l,w),a[w]=oe[6]}}#p(e,t,r,s){let a=oe[0],o=oe[1],l=oe[2],i=oe[3],u=oe[4],c=oe[5],f=oe[6],h=xn,m=0,y=0;if(o>0&&u<0||o<0&&u>0){let v=-o/u;v<=f&&(f=v,h=Rr)}let d=this.#t,x=d.kind,p=d.root,_=d.turned,k=d.box,b=d.link,w=d.tri,g=this.#d,A=this.#b;if(this.#s>0){let v=mt(i),$=mt(u),R=mt(c),z=this.#u,E=this.#n,P=this.#m,U=this.#h,M=this.#e,I=this.#r,C=this.#i,T=0,F=pt(z,0,a,o,l,v,$,R,f);for(F<=f&&(P[0]=0,U[0]=F,T=1);T>0;){if(T--,U[T]>f)continue;let G=P[T],X=E[G*2],L=E[G*2+1];if(L===0){let N=pt(z,X*6,a,o,l,v,$,R,f),H=pt(z,X*6+6,a,o,l,v,$,R,f);N<=f?H<=f&&H<N?(P[T]=X,U[T++]=N,P[T]=X+1,U[T++]=H):(H<=f&&(P[T]=X+1,U[T++]=H),P[T]=X,U[T++]=N):H<=f&&(P[T]=X+1,U[T++]=H);continue}for(let N=X,H=X+L;N<H;N++){let Q=M[N],V=I[N],Z=C[N*3],le=C[N*3+1],fe=C[N*3+2];if(x[Q]===vn&&(V&1)===0){let S=(Q*rt+V)*6,q=(_[S]+Z-a)*v,B=(_[S+3]+Z-a)*v,ue=0,ee=0;if(q>B){let me=q;q=B,B=me}let re=(_[S+1]+le-o)*$,ne=(_[S+4]+le-o)*$;if(re>ne){let me=re;re=ne,ne=me}if(re>q&&(q=re,ue=1),ne<B&&(B=ne,ee=1),re=(_[S+2]+fe-l)*R,ne=(_[S+5]+fe-l)*R,re>ne){let me=re;re=ne,ne=me}re>q&&(q=re,ue=2),ne<B&&(B=ne,ee=2),q<=B&&(q>0?q<=f&&(f=q,h=kn,m=N,y=ue):B>0&&B<=f&&(f=B,h=kn,m=N,y=ee));continue}let te=V*9,D=a-Z,Y=o-le,W=l-fe,ae=K[te],de=K[te+1],he=K[te+2],Le=K[te+3],ke=K[te+4],Be=K[te+5],We=K[te+6],J=K[te+7],j=K[te+8];ce[0]=ae*D+Le*Y+We*W,ce[1]=de*D+ke*Y+J*W,ce[2]=he*D+Be*Y+j*W,ce[3]=ae*i+Le*u+We*c,ce[4]=de*i+ke*u+J*c,ce[5]=he*i+Be*u+j*c,ce[6]=f,wn(k,b,w,p[Q],g,A),ht>=0&&(f=ce[6],h=_n,m=N,y=ht)}}}if(this.#c.length>0){let v=this.#o;ce[0]=a-v[0],ce[1]=o-v[1],ce[2]=l-v[2],ce[3]=i,ce[4]=u,ce[5]=c,ce[6]=f,wn(this.#c,this.#l,this.#f,0,g,A),ht>=0&&(f=ce[6],h=Fr,y=ht)}if(h===xn){e&&(e[t]=0,e[t+1]=0,e[t+2]=0),r&&(r[s]=-3),oe[6]=1/0;return}if(e)if(h===_n)gn(w,y,this.#r[m],e,t);else if(h===Fr)gn(this.#f,y,0,e,t);else{let v=t+(h===Rr?1:y);e[t]=0,e[t+1]=0,e[t+2]=0,e[v]=oe[3+v-t]>0?-1:1}r&&(r[s]=h===Rr?-1:h===Fr?-2:this.#a[m]),oe[6]=f}};var Ue=__tasMath.fround;function Xr(n){let e=__tasMath.floor(n.length/9),t=new Uint32Array(e);if(!e)return t;let r=[0,1,2].map(o=>Float32Array.from({length:e},(l,i)=>{let u=n[i*9+o],c=n[i*9+3+o],f=n[i*9+6+o];return Ue(.5*Ue(__tasMath.max(u,c,f)+__tasMath.min(u,c,f)))})),s=Uint32Array.from({length:e},(o,l)=>l),a=[[0,e]];for(;a.length;){let[o,l]=a.pop(),i=l-o;if(i<=1)continue;let u=Ue(1/i),c=[0,0,0],f=0,h=-1;for(let d=0;d<3;d++){let x=0,p=0;for(let _=o;_<l;_++)x=Ue(x+r[d][s[_]]);x=Ue(x*u);for(let _=o;_<l;_++){let k=Ue(r[d][s[_]]-x);p=Ue(p+Ue(k*k))}p=Ue(p*Ue(1/(i-1))),c[d]=x,p>h&&(h=p,f=d)}let m=o;for(let d=o;d<l;d++)if(r[f][s[d]]>c[f]){let x=s[d];s[d]=s[m],s[m++]=x}let y=__tasMath.floor(i/3);(m<=o+y||m>=l-1-y)&&(m=o+(i>>1)),a.push([o,m],[m,l])}for(let o=0;o<e;o++)t[s[o]]=o;return t}function Mn(n,e,t,r){let s=new Map;for(let b of n)s.set(b.id,{v:b.vertices});let a=32,o=new Set,l=new Set;if(r){let b=__tasMath.ceil((r.radius+32)/a);for(let w=0;w+2<r.path.length;w+=3){let g=__tasMath.floor(r.path[w]/a),A=__tasMath.floor(r.path[w+1]/a),v=__tasMath.floor(r.path[w+2]/a),$=`${g},${A},${v}`;if(!l.has($)){l.add($);for(let R=-b;R<=b;R++)for(let z=-b;z<=b;z++)for(let E=-b;E<=b;E++)o.add(`${g+R},${A+z},${v+E}`)}}}let i=[],u=0;for(let b of e){let w=s.get(b.id);!w||!Ve(Xe(b.rot,b.axis))||r&&!b.always&&!o.has(`${__tasMath.floor(b.x*5/a)},${__tasMath.floor(b.y*5/a)},${__tasMath.floor(b.z*5/a)}`)||(i.push(b),u+=w.v.length)}let c=t?t.vertices:[],f=__tasMath.floor(c.length/9)*9,h=new Float32Array(u+f),m=new Uint32Array((u+f)/9),y=new Float32Array((i.length+1)*4),d=new Uint32Array((u+f)/9),x=__tasMath.fround,p=0,_=(b,w,g,A)=>{let v=x(b[w]),$=x(b[w+1]),R=x(b[w+2]);for(let z=0;z<9;z+=3,p+=3){let E=z?x(x(b[w+z])-v):v,P=z?x(x(b[w+z+1])-$):$,U=z?x(x(b[w+z+2])-R):R;h[p]=g[A]*E+g[A+1]*P+g[A+2]*U,h[p+1]=g[A+3]*E+g[A+4]*P+g[A+5]*U,h[p+2]=g[A+6]*E+g[A+7]*P+g[A+8]*U}},k=b=>{let w=p/9;for(let g=0;g<b.length;g++)d[w+g]=w+b[g]};if(i.forEach((b,w)=>{let g=s.get(b.id),A=g.v,v=Xe(b.rot,b.axis)*9,$=b.x*5,R=b.y*5,z=b.z*5;y.set([$,R,z,Kt($,R,z)],w*4),m.fill(w,p/9,(p+A.length)/9),k(g.order??=Xr(A));for(let E=0;E<A.length;E+=9)_(A,E,K,v)}),t&&f){let b=t.offset,w=i.length;y.set([b.x,b.y,b.z,Kt(b.x,b.y,b.z)],w*4),m.fill(w,p/9),k(Xr(c));for(let g=0;g<f;g+=9)_(c,g,K,0)}return{tris:h,part:m,origins:y,order:d,known:r?Ns(r):void 0}}var Gs=1<<18;function Ns(n){let{path:e}=n,t=[1/0,1/0,1/0],r=[-1/0,-1/0,-1/0];for(let f=0;f<e.length;f++)t[f%3]=__tasMath.min(t[f%3],e[f]),r[f%3]=__tasMath.max(r[f%3],e[f]);if(!(r[0]>=t[0]))return;let s=__tasMath.max(8,n.radius/3),a=f=>__tasMath.floor((r[f]-t[f]+2*n.radius)/s)+1;for(;a(0)*a(1)*a(2)>Gs;)s*=1.25;let o=[a(0),a(1),a(2)],l=[t[0]-n.radius,t[1]-n.radius,t[2]-n.radius],i=new Uint32Array(__tasMath.ceil(o[0]*o[1]*o[2]/32)),u=__tasMath.max(0,__tasMath.floor(n.radius/s-.5)),c=new Set;for(let f=0;f+2<e.length;f+=3){let h=[0,1,2].map(y=>__tasMath.floor((e[f+y]-l[y])/s)),m=h[0]+o[0]*(h[1]+o[1]*h[2]);if(!c.has(m)){c.add(m);for(let y=h[0]-u;y<=h[0]+u;y++)for(let d=h[1]-u;d<=h[1]+u;d++)for(let x=h[2]-u;x<=h[2]+u;x++){if(y<0||d<0||x<0||y>=o[0]||d>=o[1]||x>=o[2])continue;let p=y+o[0]*(d+o[1]*x);i[p>>5]|=1<<(p&31)}}}return{min:l,size:s,dims:o,bits:i}}function Sn(n){let e=__tasMath.floor(n.length/9),t=new Float32Array(e*9);for(let r=0;r<e*9;r+=9)for(let s=0;s<3;s++)t[r+s]=n[r+s],t[r+3+s]=n[r+3+s]-n[r+s],t[r+6+s]=n[r+6+s]-n[r+s];return{tris:t,part:new Uint32Array(e),origins:new Float32Array([0,0,0,1]),order:Uint32Array.from({length:e},(r,s)=>s)}}function Tn(n){let e=n.tris,t=e.length/9|0,r=new Float32Array(t*3),s=new Float32Array(t*3),a=new Float32Array(t*3);for(let w=0,g=0;w<t;w++){let A=n.part[w]*4;for(let v=0;v<3;v++,g++){let $=w*9+v,R=e[$]+n.origins[A+v],z=R+e[$+3],E=R+e[$+6],P=R<z?R<E?R:E:z<E?z:E,U=R>z?R>E?R:E:z>E?z:E;r[g]=P-1e-4,s[g]=U+1e-4,a[g]=(P+U)*.5}}let o=new Uint32Array(t);for(let w=0;w<t;w++)o[w]=w;let l=__tasMath.max(1,2*t),i=new ArrayBuffer(l*32),u=new Float32Array(i),c=new Uint32Array(i),f=1,h=0,m=new Float64Array(72),y=new Int32Array(12),d=new Float64Array(12),x=new Int32Array(12),p=[0,0,t,1];for(;p.length;){let w=p.pop(),g=p.pop(),A=p.pop(),v=p.pop();w>h&&(h=w);let $=1/0,R=1/0,z=1/0,E=-1/0,P=-1/0,U=-1/0,M=1/0,I=1/0,C=1/0,T=-1/0,F=-1/0,G=-1/0;for(let te=A;te<g;te++){let D=o[te]*3;r[D]<$&&($=r[D]),r[D+1]<R&&(R=r[D+1]),r[D+2]<z&&(z=r[D+2]),s[D]>E&&(E=s[D]),s[D+1]>P&&(P=s[D+1]),s[D+2]>U&&(U=s[D+2]);let Y=a[D],W=a[D+1],ae=a[D+2];Y<M&&(M=Y),W<I&&(I=W),ae<C&&(C=ae),Y>T&&(T=Y),W>F&&(F=W),ae>G&&(G=ae)}let X=v*8;u[X]=$,u[X+1]=R,u[X+2]=z,u[X+4]=E,u[X+5]=P,u[X+6]=U;let L=g-A;if(L<=4){c[X+3]=A,c[X+7]=L;continue}let N=T-M,H=F-I,Q=G-C,V=N>=H&&N>=Q?0:H>=Q?1:2,Z=V===0?N:V===1?H:Q,le=A+g>>1;if(Z>0){let te=V===0?M:V===1?I:C,D=12/Z;y.fill(0);for(let S=0;S<12;S++)for(let q=0;q<3;q++)m[S*6+q]=1/0,m[S*6+3+q]=-1/0;for(let S=A;S<g;S++){let q=o[S]*3,B=(a[q+V]-te)*D|0;B>=12&&(B=11),y[B]++;let ue=B*6;for(let ee=0;ee<3;ee++)r[q+ee]<m[ue+ee]&&(m[ue+ee]=r[q+ee]),s[q+ee]>m[ue+3+ee]&&(m[ue+3+ee]=s[q+ee])}let Y=1/0,W=1/0,ae=1/0,de=-1/0,he=-1/0,Le=-1/0,ke=0,Be=S=>{Y=__tasMath.min(Y,m[S]),W=__tasMath.min(W,m[S+1]),ae=__tasMath.min(ae,m[S+2]),de=__tasMath.max(de,m[S+3]),he=__tasMath.max(he,m[S+4]),Le=__tasMath.max(Le,m[S+5])},We=()=>{let S=de-Y,q=he-W,B=Le-ae;return S*q+q*B+B*S};for(let S=11;S>0;S--)y[S]&&(Be(S*6),ke+=y[S]),x[S]=ke,d[S]=ke?We():0;Y=W=ae=1/0,de=he=Le=-1/0,ke=0;let J=1/0,j=-1;for(let S=0;S<11;S++){if(y[S]&&(Be(S*6),ke+=y[S]),!ke||!x[S+1])continue;let q=We()*ke+d[S+1]*x[S+1];q<J&&(J=q,j=S+1)}if(j>0){let S=A,q=g-1;for(;S<=q;){let B=(a[o[S]*3+V]-te)*D|0;if(B>=12&&(B=11),B<j)S++;else{let ue=o[S];o[S]=o[q],o[q]=ue,q--}}S>A&&S<g&&(le=S)}}let fe=f;f+=2,c[X+3]=fe,c[X+7]=0,p.push(fe,A,le,w+1,fe+1,le,g,w+1)}t===0&&(u.fill(0),u[0]=u[1]=u[2]=1e30,u[4]=u[5]=u[6]=-1e30,c[3]=0,c[7]=0);let _=new Float32Array(__tasMath.max(1,t)*9),k=new Uint32Array(__tasMath.max(1,t)),b=new Uint32Array(__tasMath.max(1,t));for(let w=0;w<t;w++){let g=o[w]*9;for(let A=0;A<9;A++)_[w*9+A]=e[g+A];k[w]=n.part[o[w]],b[w]=n.order[o[w]]}return{nodes:u.slice(0,f*8),links:c.slice(0,f*8),tris:_,part:k,origins:n.origins,order:b,nodeCount:f,triCount:t,depth:h}}var Pr=__tasMath.fround(.001),Ws=__tasMath.fround(.0025);var Qa=__tasMath.fround(Pr*__tasMath.fround(Ws*-3928)),Hs=__tasMath.fround(__tasMath.pow(__tasMath.fround(.9),Pr)),qs=__tasMath.fround(__tasMath.pow(__tasMath.fround(.4),Pr));var Za=__tasMath.fround(.12),eo=__tasMath.fround(.331);var to=__tasMath.fround(1.35);var ro=__tasMath.fround(.02),no=__tasMath.fround(.01);var so=__tasMath.fround(.05458274856209755);var ao=__tasMath.fround(.85),oo=__tasMath.fround(.2),io=__tasMath.fround(.8),lo=__tasMath.fround(-.04),uo=__tasMath.fround(.1);var Rn=64;var Fn=2,$n=4;var Xn=8;function Pn(n,e=!0){let t=n instanceof Float32Array?Sn(n):n,r=Tn(t);if(r.depth>47)throw new Error("BVH too deep");let s=new ArrayBuffer(__tasMath.max(1,r.triCount)*48),a=new Float32Array(s),o=new Uint32Array(s);for(let c=0;c<r.triCount;c++){let f=c*9,h=c*12;a[h]=r.tris[f],a[h+1]=r.tris[f+1],a[h+2]=r.tris[f+2],o[h+3]=r.part[c],a[h+4]=r.tris[f+3],a[h+5]=r.tris[f+4],a[h+6]=r.tris[f+5],o[h+7]=r.order[c],a[h+8]=r.tris[f+6],a[h+9]=r.tris[f+7],a[h+10]=r.tris[f+8]}let l=new Float32Array(r.nodes),i=new Uint32Array(l.buffer),u=new Uint32Array(8192);for(let c=3;c<i.length;c+=4)i[c]=r.links[c];return t.known&&u.set(t.known.bits),{nodes:l,tris:a,origins:t.origins,bits:u,known:t.known?{min:t.known.min,size:t.known.size,dims:t.known.dims}:null,flags:(e?1:0)|(t.known?2:0),count:r.triCount}}function Ur(n,e,t,r,s){if(n.closed)throw new Error("This version of Better Editor is not known to the graphics card");let a=n.fx(),o=e.extra?[{id:255,x:e.offset.x/5,y:e.offset.y/5,z:e.offset.z/5,rot:0,axis:0,always:!0}]:[],l=e.extra?Ks(e.extra,e.offset,r,s):null,i=Pn(Mn(l?[...t.filter(u=>u.id!==255),{id:255,vertices:l}]:t,[...e.placed,...o],{vertices:e.load.mountain,offset:e.offset},{path:r,radius:s}));return i.fx=a&&bn(a.tables,a.car,r,s,e.gates.cps),i}function Ks(n,e,t,r){let a=new Set,o=new Set,l=__tasMath.ceil(r/16),i=(f,h,m)=>(f+2048)*16777216+(h+2048)*4096+(m+2048);for(let f=0;f+2<t.length;f+=3){let h=__tasMath.floor((t[f]-e.x)/16),m=__tasMath.floor((t[f+1]-e.y)/16),y=__tasMath.floor((t[f+2]-e.z)/16),d=i(h,m,y);if(!o.has(d)){o.add(d);for(let x=-l;x<=l;x++)for(let p=-l;p<=l;p++)for(let _=-l;_<=l;_++)a.add(i(h+x,m+p,y+_))}}let u=new Float32Array(n.length),c=0;for(let f=0;f+8<n.length;f+=9){let h=[0,1,2].map(d=>__tasMath.floor(__tasMath.min(n[f+d],n[f+3+d],n[f+6+d])/16)),m=[0,1,2].map(d=>__tasMath.floor(__tasMath.max(n[f+d],n[f+3+d],n[f+6+d])/16)),y=(m[0]-h[0]+1)*(m[1]-h[1]+1)*(m[2]-h[2]+1)>512;for(let d=h[0];d<=m[0]&&!y;d++)for(let x=h[1];x<=m[1]&&!y;x++)for(let p=h[2];p<=m[2]&&!y;p++)y=a.has(i(d,x,p));if(y)for(let d=0;d<9;d++)u[c++]=n[f+d]}return u.slice(0,c)}var Vs=24,js=7e6,Cr=48,Ys=n=>({center:[...n.c],half:[...n.h],rot:[n.u[0],n.u[3],n.u[6],n.u[1],n.u[4],n.u[7],n.u[2],n.u[5],n.u[8]]}),Vt=n=>{let e=2166136261,t=5381;for(let r=0;r<n.length;r++)e=__tasMath.imul(e^n[r],16777619),t=__tasMath.imul(t,33)+n[r]|0;return(e>>>0)*2097152+(t&2097151)},jt=class{#t;#s;#e;#r;#i;#a;#u=[];#n=[];#o=[];#c=0;#l;#f;#m={p:[0,0,0],dir:[0,0,1],speed:1};#h=[];#d=[];#b=[];#p=new Set;n;drift=-1;constructor(e,t,r,s,a){this.#t=e,this.#e=a,this.#r=new Dt(a.changes,a.from,a.to),this.#i=At(a.seed^1540483477);let o=new Nt(a.plan,r.gates),l=new Float64Array(Gt),i=[],u=[];for(t.restore(null),o.reset(l);t.tick<a.from;){let w=Wt(t.step(a.keys[t.tick]),l);t.tick===1&&o.reset(l),o.step(t.tick,l,w>>8,(w&2)!==0,!1)}t.tick||(Wt(t.step(0),l),t.restore(null));let c=o.hits,f=__tasMath.abs(l[7]);this.#a=Tt(t.heap.buffer,t.carPointer(),t.fx());let h=-1;for(;t.tick<a.check;){let w=Wt(t.step(a.keys[t.tick]),l);if(u.push(l[0],l[1],l[2],l[7]),t.tick%40===0&&i.push(l[0],l[1],l[2]),h<0&&o.step(t.tick,l,w>>8,(w&2)!==0,!0)&&(h=t.tick),w&2&&h>=0&&t.tick>h+20)break}i.push(l[0],l[1],l[2]);let m=u.length/4,y=this.#l=__tasMath.min(m,h>=0&&a.plan.scoring.alpha===0?h-a.from+2:m),d=(y-1)*4,x=__tasMath.max(0,y-21)*4,p=[0,1,2].map(w=>u[d+w]-u[x+w]),_=__tasMath.hypot(...p)||1;this.#m={p:u.slice(d,d+3),dir:p.map(w=>w/_),speed:__tasMath.max(1,__tasMath.abs(u[d+3])/3.6)},this.#f=a.worth||__tasMath.max(10,__tasMath.abs(u[d+3]),f/2);let k=w=>this.#u.push(Ys(w))-1;for(let w of a.plan.noGo)w.on&&k(et(w.box));this.#c=this.#u.length;for(let w of a.plan.goals.filter(g=>g.on&&g.ways.length).slice(c)){let g={at:[],strict:[],boxes:[]};for(let A of w.ways)for(let v of A.kind==="box"?[et(A.box)]:A.kind==="cp"?r.gates.cps[A.n]??[]:r.gates.finish)g.boxes.push(v),!(this.#u.length>=Rn)&&(g.at.push(k(v)),g.strict.push(A.kind!=="box"));this.#n.push(g)}let b=a.plan.near;if(b)for(let w of b.ways)this.#o.push(...w.kind==="box"?[et(w.box)]:w.kind==="cp"?r.gates.cps[w.n]??[]:r.gates.finish);this.#s=Ur(t,r,s,i,60+this.#l*.01),this.n=__tasMath.max(2048,__tasMath.min(16384,__tasMath.floor(js/this.#l/1024)*1024))}add(e){for(let t of e){let r=Vt(t.keys),s=this.#h.findIndex(o=>Vt(o.keys)===r);s>=0&&this.#h.splice(s,1);let a=this.#h.findIndex(o=>nn(t.score,o.score));a>=0?this.#h.splice(a,0,t):this.#h.push(t)}this.#h.length=__tasMath.min(this.#h.length,Vs)}async round(e,t,r){let{from:s,to:a,keys:o,plan:{scoring:l}}=this.#e,i=this.n,u=this.#l,c=this.#h,f=this.#i,h=this.#r,m=new Uint8Array(i*u),y=o.slice(),d=new Uint8Array(i),x=a-s,p=__tasMath.min(c.length,8);for(let I=0;I<i;I++){let C=f(),T=this.#d,F=this.#b,G=I<p||!T.length?0:I%3;if(y.set(G===0?c[I<p?I:__tasMath.floor(C*C*c.length)].keys:G===1||!F.length?T[__tasMath.floor(C*C*T.length)].keys:F[__tasMath.floor(C*F.length)],s),I>=p){let X=null;c.length+T.length>1&&(X=this.#g,X.set(T.length&&f()<.6?T[__tasMath.floor(f()*T.length)].keys:c[__tasMath.floor(f()*c.length)].keys,s)),h.try(y,f,X),d[I]=h.used}m.set(y.subarray(s,s+u),I*u),I%512===511&&await r()}let _=l.alpha>0&&l.when==="arrival",k=_?__tasMath.max(8,__tasMath.ceil(u/64)):0,b=await this.#t({start:this.#a,n:i,ticks:u,keys:m,sampleEvery:k,gates:this.#u,throttle:t,targetMs:5+9*t},this.#s);this.#s=null,await r();let w=this.#u.length,g=new Uint8Array(i),A=new Float64Array(i),v=[],$=$e(),R=this.#m;for(let I=0;I<i;I++){if(b.flags[I]&(Fn|$n))continue;let C=I*w,T=I*Ee,F=b.final,G=0;for(let V of this.#n){let Z=1/0;if(V.at.forEach((le,fe)=>{let te=b.gateTicks[C+le];te&&(te>=G||!V.strict[fe])&&(Z=__tasMath.min(Z,__tasMath.max(te,G)))}),Z===1/0)break;G=Z,g[I]++}let X=this.#n.length>0&&g[I]===this.#n.length,L=X&&(l.alpha===0||l.when==="arrival"),N=!1;for(let V=0;V<this.#c;V++)b.gateTicks[C+V]&&(!L||b.gateTicks[C+V]<=G)&&(N=!0);if(N)continue;let H=F[T+O.SPEED];if(X&&_){let V=__tasMath.max(0,__tasMath.min(b.samplesPer-1,__tasMath.round(G/k)-1));H=b.samples[(I*b.samplesPer+V)*Xn+3]}l.speed==="raw"&&(H=__tasMath.abs(H));let Q=0;if(X){let V=((F[T]-R.p[0])*R.dir[0]+(F[T+1]-R.p[1])*R.dir[1]+(F[T+2]-R.p[2])*R.dir[2])/R.speed;Q=-(G-__tasMath.max(-.5,__tasMath.min(.5,V*50)))/1e3*(this.#f/3.6)}else if(this.#n.length||this.#o.length){Ke(F[T],F[T+1],F[T+2],F[T+O.QUAT],F[T+O.QUAT+1],F[T+O.QUAT+2],F[T+O.QUAT+3],$);let V=1/0;for(let Z of this.#n.length?this.#n[g[I]].boxes:this.#o)V=__tasMath.min(V,ut($,Z));Q=-V}A[I]=(1-l.alpha)*Q+l.alpha*H,this.#e.cost&&(A[I]-=this.#e.cost*this.#y(m,I*u,__tasMath.min(x,u))),v.push(I)}this.drift<0&&(this.drift=__tasMath.hypot(b.final[0]-R.p[0],b.final[1]-R.p[1],b.final[2]-R.p[2]));let z=(I,C)=>g[I]!==g[C]?g[I]>g[C]:A[I]>A[C];v.sort((I,C)=>z(I,C)?-1:z(C,I)?1:0);let E=__tasMath.max(6,v.indexOf(0)),P=[],U=new Uint8Array(i),M=I=>{let C=o.slice(s,a);return C.set(m.subarray(I*u,I*u+__tasMath.min(x,u))),C};for(let I of v.slice(0,Cr)){let C=M(I),T=Vt(C);this.#d.some(F=>F.hash===T)||this.#d.push({keys:C,hash:T,hits:g[I],value:A[I]})}this.#d.sort((I,C)=>C.hits-I.hits||C.value-I.value),this.#d.length=__tasMath.min(this.#d.length,Cr),this.#b=Array.from({length:__tasMath.min(Cr,v.length)},()=>M(v[__tasMath.floor(f()*f()*v.length*.08)]));for(let I=0;I<v.length&&P.length<e&&I<E*2;I++){let C=v[I];if(U[C]=1,C<p)continue;let T=M(C),F=Vt(T);this.#p.has(F)||(this.#p.add(F),P.push(T))}this.#p.size>2e5&&this.#p.clear();for(let I=p;I<i;I++)h.used=d[I],h.learn(!!U[I]);return{picks:P,tries:i,gpuMs:b.gpuMs}}#y(e,t,r){let{from:s,keys:a}=this.#e,o=s?a[s-1]:0,l=0;for(let i=0;i<=r;i++){let u=i<r?e[t+i]:a[s+r]??o;u!==o&&l++,o=u}return l}get#g(){return this.#w??=this.#e.keys.slice()}#w=null};var Lr=()=>globalThis.TM,Js=1e6,Yt=class{#t=[];#s=[];constructor(e){this.I=e;let t=new Int32Array(this.heap.buffer),r=t.length;for(;r>0&&t[r-1]===0;)r--;this.fixed=r*4}get heap(){return this.I.module.HEAPU8}load(e,t,r){let s=this.I.Track.fromSaveString(e),a=s?.getStartTransform();return!s||!a?null:{track:s,start:a,mountain:t,offset:new this.I.Vec3(r.x,r.y,r.z)}}prune(e,t){let r=e.track,s=new this.I.Track(r.environment,r.sunDirection);r.forEachPart((o,l,i,u,c,f,h,m,y)=>{t(o,l,i,u,m,y)&&s.addPart(o,l,i,u,c,f,h,m,y)});let a=r.getId();return s.getId=()=>a,{...e,track:s}}newCar(e,t){let r=Js++;return this.I.create(r,e.mountain,e.offset,e.track,e.start,t),this.#e.add(r),r}deleteCar(e){this.#e.delete(e),this.I.module.ccall("deleteCarModel","void",["number"],[e]),Lr()?.prepareCar?.(e,new Float32Array(0),{x:0,y:0,z:0},{forEachPart(){}},()=>({forEach(){}}))}step(e,t){return this.I.step({id:e},t)}steerInput(e){let t=this.I.carPointer(e);return t?new Float32Array(this.heap.buffer,t+156,1)[0]:0}velocity(e,t){let r=this.I.carPointer(e);if(!r)return t.fill(0);let s=new Uint32Array(this.heap.buffer,r+36,1)[0],a=new Float32Array(this.heap.buffer,s+312,3);return t[0]=a[0],t[1]=a[1],t[2]=a[2],t}kick(e,t){let r=this.I.carPointer(e);if(!r)return;let s=new Uint32Array(this.heap.buffer,r+36,1)[0],a=new Float32Array(this.heap.buffer,s+312,3);for(let o=0;o<3;o++)a[o]+=t[o]}#e=new Set;#r=[];save(e){let t=this.heap,r=this.#t[e];(!r||r.length<t.length)&&(r=this.#t[e]=new Uint8Array(t.length)),r.set(t),this.#s[e]=t.length;let s=Lr();this.#r[e]=s?.fxSave?[...this.#e].map(a=>[a,s.fxSave(a)]):[]}restore(e){let t=this.#t[e];if(!t)throw new Error("empty snapshot slot");let r=this.#s[e],s=this.heap;s.set(r===t.length?t:t.subarray(0,r)),s.length>r&&s.fill(0,r);for(let[a,o]of this.#r[e]??[])o!=null&&Lr()?.fxLoad?.(a,o)}dropSlot(e){this.#t[e]=null}freeSlots(){this.#t=[],this.#s=[],this.#r=[]}};var Cn=0,Br=1;function Un(n,e){let t=[],r=[];for(let l=0;l<n.length;l++){let i=n[l],u=e.get(i.id),c=Xe(i.rot,i.axis);if(!u||!Ve(c)||u.type!==Cn&&u.type!==Br||u.type===Cn&&i.cp==null)continue;let f=c*9,h=[i.x*5,i.y*5,i.z*5],m=[0,0,0],y=[0,0,0];for(let x=0;x<3;x++){let p=h[x],_=0;for(let k=0;k<3;k++){let b=K[f+x*3+k];p+=b*u.center[k],_+=(b<0?-b:b)*u.size[k]/2}m[x]=p-_,y[x]=p+_}let d={order:u.type===Br?-1:i.cp,rank:0,part:l,min:m,max:y,turn:c&1?{r:K.subarray(f,f+9),half:[u.size[0]/2,u.size[1]/2,u.size[2]/2]}:null,normal:[K[f+2]+0,K[f+5]+0,K[f+8]+0]};(u.type===Br?r:t).push(d)}let s=[...new Set(t.map(l=>l.order))].sort((l,i)=>l-i),a=new Map(s.map((l,i)=>[l,i])),o=s.map(()=>[]);for(let l of t)l.rank=a.get(l.order),o[l.rank].push(l);for(let l of r)l.rank=s.length;return{groups:o,finish:r}}var Ro=new Float64Array([0,.616,-.153]),Fo=new Float64Array([.773,.382,1.843]),$o=new Float64Array(9),Xo=new Float64Array(9),Po=new Float64Array(3),Co=new Float64Array(3);var Ln=()=>globalThis.TM,Bn=n=>n.turn?en([0,1,2].map(e=>(n.min[e]+n.max[e])/2),n.turn.r,n.turn.half):Zr(n.min,n.max),Jt=class{parts;#t=new Map;#s;#e=null;constructor(e,t){this.parts=t,this.#s=new Yt(e);for(let r of t)r.detector&&this.#t.set(r.id,r.detector)}read(e,t){let r=this.#s.load(e.trackData,e.mountainVertices,e.mountainOffset);if(!r)return null;let s=[];r.track.forEachPart((u,c,f,h,m,y,d,x,p)=>s.push({id:h,x:u,y:c,z:f,rot:m,axis:y,cp:x,start:p,color:d}));let a=Ln(),o=this.#t;if(a)for(let{id:u}of s){let c=o.has(u)?null:a.byId.get(u)?.p,f=c==null?null:a.data.proxies.find(h=>h.id===c)?.detector;f&&o.set(u,f)}let{groups:l,finish:i}=Un(s,o);return{load:r,placed:s,groups:l,finish:i,gates:{cps:l.map(u=>u.map(Bn)),finish:i.map(Bn)},offset:e.mountainOffset,extra:t?this.#r(r):null,start:r.track.getStartTransform()}}#r(e){let t=Ln();if(!t)return null;let r=t.prepareCar,s=null;t.prepareCar=(...o)=>{let l=r.apply(t,o);return l.vertices.length>(s?.length??0)&&(s=l.vertices),l};try{this.#s.deleteCar(this.#s.newCar(e))}finally{t.prepareCar=r}let a=s;return a&&a.length>e.mountain.length?a.slice(e.mountain.length):null}rays(e){if(!e.extra)return this.#e??=new Rt(this.parts),new Ft(this.#e,e.placed,{vertices:e.load.mountain,offset:e.offset});let r=new Set(e.placed.map(a=>a.id)),s=new Rt([...this.parts.filter(a=>r.has(a.id)),{id:255,vertices:e.extra}]);return new Ft(s,[...e.placed,{id:255,x:e.offset.x/5,y:e.offset.y/5,z:e.offset.z/5,rot:0,axis:0}],{vertices:e.load.mountain,offset:e.offset})}triangles(e){let t=new Map(this.parts.map(u=>[u.id,u.vertices])),r=e.extra?e.extra.length:0;for(let u of e.placed)Ve(Xe(u.rot,u.axis))&&(r+=t.get(u.id)?.length??0);let s=new Float32Array(r),a=new Uint8Array(r/9),o=new Uint8Array(r/9),l=0;for(let u of e.placed){let c=t.get(u.id),f=Xe(u.rot,u.axis)*9;if(!(!c||!Ve(f/9))){a.fill(u.id,l/9,(l+c.length)/9),o.fill(u.color,l/9,(l+c.length)/9);for(let h=0;h<c.length;h+=3,l+=3){let m=c[h],y=c[h+1],d=c[h+2];s[l]=K[f]*m+K[f+1]*y+K[f+2]*d+u.x*5,s[l+1]=K[f+3]*m+K[f+4]*y+K[f+5]*d+u.y*5,s[l+2]=K[f+6]*m+K[f+7]*y+K[f+8]*d+u.z*5}}}if(e.extra){a.fill(255,l/9);for(let u=0;u<e.extra.length;u+=3,l+=3)s[l]=e.extra[u]+e.offset.x,s[l+1]=e.extra[u+1]+e.offset.y,s[l+2]=e.extra[u+2]+e.offset.z}let i=e.load.mountain.slice();for(let u=0;u<i.length;u+=3)i[u]+=e.offset.x,i[u+1]+=e.offset.y,i[u+2]+=e.offset.z;return{vertices:s,part:a,color:o,mountain:i}}};var je=1.5;function zn(n,e){let t=[],r=[],s=new Float64Array(3),a=0,o=0,l=0,i=!1,u=0;for(let c=0;c<n;c++){let f=e(c,s);if(!i){t.push(s[0],s[1],s[2]),r.push(f),i=!0,[a,o,l]=s,u=je;continue}let h=s[0]-a,m=s[1]-o,y=s[2]-l,d=__tasMath.sqrt(h*h+m*m+y*y);for(;d>=u;){let x=u/d;a+=h*x,o+=m*x,l+=y*x,t.push(a,o,l),r.push(f),h=s[0]-a,m=s[1]-o,y=s[2]-l,d=__tasMath.sqrt(h*h+m*m+y*y),u=je}u-=d,a=s[0],o=s[1],l=s[2]}return{n:r.length,at:Float32Array.from(t),time:Float32Array.from(r)}}var Qt=class{route;i=0;s=0;time=0;off2=0;constructor(e){this.route=e}find(e,t,r,s=6,a=40){let{at:o,n:l,time:i}=this.route,u=__tasMath.max(0,this.i-s),c=__tasMath.min(l-1,this.i+a),f=1/0,h=this.i;for(let w=u;w<=c;w++){let g=o[w*3]-e,A=o[w*3+1]-t,v=o[w*3+2]-r,$=g*g+A*A+v*v;$<f&&(f=$,h=w)}this.i=h,this.off2=f;let m=__tasMath.min(l-1,h+1),y=__tasMath.max(0,m-1),d=o[m*3]-o[y*3],x=o[m*3+1]-o[y*3+1],p=o[m*3+2]-o[y*3+2],_=__tasMath.sqrt(d*d+x*x+p*p)||1;d/=_,x/=_,p/=_;let k=(e-o[h*3])*d+(t-o[h*3+1])*x+(r-o[h*3+2])*p;k=__tasMath.max(-je,__tasMath.min(je,k))/je,this.s=(h+k)*je;let b=k>=0?__tasMath.min(l-1,h+1):__tasMath.max(0,h-1);this.time=i[h]+(i[b]-i[h])*(k<0?-k:k)}};var Ye=[3,1,9,2,0,8,6,4,12],Gn=[4,8,14,22,32,46,64,90],Nn=[0,-7,7,-16,16,-28,28,-45,45,-70,70,-110,110],Wn=[[0,4],[0,10],[-20,8],[20,8]],Zt=Nn.length+Wn.length,Dn=120,Pe=21+Gn.length*3+4+Zt+2,nt=new Float32Array(Zt*3);{let n=__tasMath.PI/180,e=0;for(let t of Nn)nt[e++]=-__tasMath.sin(t*n),nt[e++]=0,nt[e++]=__tasMath.cos(t*n);for(let[t,r]of Wn)nt[e++]=-__tasMath.sin(t*n)*__tasMath.cos(r*n),nt[e++]=-__tasMath.sin(r*n),nt[e++]=__tasMath.cos(t*n)*__tasMath.cos(r*n)}var On=$e(),$t=class{sight=new Float32Array(Pe);along;car=new Float32Array(ft);cp=0;keys=new Uint8Array(4096);n=0;reward=0;end=0;#t;#s;#e;rules;#r=0;#i=0;#a=4;#u=!1;#n=new Float64Array(9);#o=new Float32Array(Zt);#c=new Float64Array(3);constructor(e,t,r,s,a){this.#t=e,this.#e=t,this.#s=r,this.rules=a,this.along=new Qt(s)}begin(e,t){let r=this.car;r.set(e.car),this.cp=e.cp,this.along.i=e.at,this.along.find(r[0],r[1],r[2],12,12),this.#i=this.along.time,this.n=this.#r=0,this.#a=1,this.#u=t,this.end=0,this.#h()}act(e){this.#l(e,null,0)}replay(e,t,r){this.#l(r,e,t)}#l(e,t,r){let s=this.#t,a=this.rules.every,o=Ye[e],l=!1;this.#f(a);for(let i=0;i<a&&!l;i++){t&&(o=t[r+i]);let u=s.step(o);if(this.keys[this.n++]=o,u[11]&2&&(l=!0),l||i===a-1){let c=l?15:12;St(s.heap.buffer,s.carPointer(),this.car),this.#m(e,u[c]|u[c+1]<<8,l)}}}#f(e){if(this.n+e>this.keys.length){let t=new Uint8Array(this.keys.length*2);t.set(this.keys),this.keys=t}}arrive(e,t,r){let s=this.car,a=this.#e.gates;for(let i=0;i<ft;i++)s[i]=t[r+i];this.n+=this.rules.every;let o=this.cp;Ke(s[0],s[1],s[2],s[O.QUAT],s[O.QUAT+1],s[O.QUAT+2],s[O.QUAT+3],On);let l=i=>!!i?.some(u=>ut(On,u)<=0);o<a.cps.length&&l(a.cps[o])&&o++,this.#m(e,o,o>=a.cps.length&&l(a.finish))}#m(e,t,r){let s=this.car,a=this.rules.every,o=this.along.time,l=this.cp;this.cp=t,this.along.find(s[0],s[1],s[2]),this.#a=e;let i=this.along.time;this.reward=__tasMath.max(-5,__tasMath.min(5,(i-o)/a)),this.cp>l&&(this.reward+=2),i>this.#i+1?(this.#i=i,this.#r=0):this.#r+=a,r?(this.end=1,this.reward+=20):this.along.off2>this.rules.lost**2||this.#r>1600||s[1]<-30?(this.end=2,this.reward-=4):this.#u&&this.n>=this.rules.long&&(this.end=3),this.#h()}#h(){let e=this.sight,t=this.car,r=this.#n,s=t[O.QUAT],a=t[O.QUAT+1],o=t[O.QUAT+2],l=t[O.QUAT+3];r[0]=1-2*(a*a+o*o),r[1]=2*(s*a-o*l),r[2]=2*(s*o+a*l),r[3]=2*(s*a+o*l),r[4]=1-2*(s*s+o*o),r[5]=2*(a*o-s*l),r[6]=2*(s*o-a*l),r[7]=2*(a*o+s*l),r[8]=1-2*(s*s+a*a);let i=0,u=(w,g,A,v)=>{e[i++]=(r[0]*w+r[3]*g+r[6]*A)*v,e[i++]=(r[1]*w+r[4]*g+r[7]*A)*v,e[i++]=(r[2]*w+r[5]*g+r[8]*A)*v};u(t[O.VEL],t[O.VEL+1],t[O.VEL+2],1/40),u(t[O.ANG],t[O.ANG+1],t[O.ANG+2],1/4),e[i++]=r[3],e[i++]=r[4],e[i++]=r[5],e[i++]=t[O.STEER];for(let w=0;w<4;w++)e[i++]=t[O.WHEELS]>>w&1;for(let w=0;w<4;w++)e[i++]=t[O.SUSP+w]*4;let{at:c,n:f}=this.along.route,h=this.along.i;u(c[h*3]-t[0],c[h*3+1]-t[1],c[h*3+2]-t[2],1/6);for(let w of Gn){let g=__tasMath.min(f-1,h+__tasMath.round(w/je));u(c[g*3]-t[0],c[g*3+1]-t[1],c[g*3+2]-t[2],1/w)}let m=this.#e.gates,y=this.cp<m.cps.length?m.cps[this.cp]:m.finish,d=0,x=0,p=0,_=1/0;for(let w of y){let g=w.c[0]-t[0],A=w.c[1]-t[1],v=w.c[2]-t[2],$=g*g+A*A+v*v;$<_&&(_=$,d=g,x=A,p=v)}let k=_<1/0?__tasMath.sqrt(_):1;u(d,x,p,1/__tasMath.max(1,k)),e[i++]=__tasMath.min(2,k/100);let b=this.#c;for(let w=0;w<3;w++)b[w]=t[w]+r[w*3+1]*.6;this.#s.castFan(b,r,nt,Dn,this.#o);for(let w=0;w<Zt;w++){let g=this.#o[w];e[i++]=g<Dn?1-g/(g+15):0}e[i++]=this.#a%3-1,e[i++]=1-__tasMath.floor(this.#a/3)}};var Qs=n=>n>=3?1:n<=-3?-1:n*(27+n*n)/(27+9*n*n),Zs=n=>{if(n>=3||n<=-3)return 0;let e=n*n,t=27+9*e;return((27+3*e)*t-18*e*(27+e))/(t*t)},Xt=class n{sizes;count;#t;#s;#e;constructor(e){this.sizes=e,this.count=n.count(e),this.#t=e.map(t=>new Float32Array(t)),this.#s=e.map(t=>new Float32Array(t)),this.#e=e.map(t=>new Float32Array(t))}static count(e){let t=0;for(let r=1;r<e.length;r++)t+=(e[r-1]+1)*e[r];return t}static fresh(e,t,r){let s=new Float32Array(n.count(e)),a=0;for(let o=1;o<e.length;o++){let l=e[o-1],i=e[o],u=(o===e.length-1?r:1.4)/__tasMath.sqrt(l);for(let c=0;c<l*i;c++)s[a++]=u*__tasMath.sqrt(-2*__tasMath.log(1-t()))*__tasMath.cos(6.283185307*t());a+=i}return s}run(e,t,r,s=0){let a=this.sizes,o=a.length-1,l=this.#t[0];for(let i=0;i<l.length;i++)l[i]=r[s+i];for(let i=1;i<=o;i++){let u=this.#t[i-1],c=this.#s[i],f=this.#t[i],h=a[i-1],m=a[i],y=t+h*m,d=i===o;for(let x=0;x<m;x++){let p=t+x*h,_=e[y+x],k=0,b=0,w=0,g=0;for(;g+3<h;g+=4)_+=e[p+g]*u[g],k+=e[p+g+1]*u[g+1],b+=e[p+g+2]*u[g+2],w+=e[p+g+3]*u[g+3];for(;g<h;g++)_+=e[p+g]*u[g];let A=_+k+b+w;c[x]=A,f[x]=d?A:Qs(A)}t=y+m}return this.#t[o]}back(e,t,r,s){let a=this.sizes,o=a.length-1;this.#e[o].set(s);let l=r+this.count;for(let i=o;i>=1;i--){let u=a[i-1],c=a[i],f=l-(u+1)*c,h=f+u*c,m=this.#e[i],y=this.#t[i-1],d=this.#e[i-1];i>1&&d.fill(0);for(let x=0;x<c;x++){let p=m[x];if(p===0)continue;let _=f+x*u;if(t[h+x]+=p,i>1)for(let k=0;k<u;k++)t[_+k]+=p*y[k],d[k]+=p*e[_+k];else for(let k=0;k<u;k++)t[_+k]+=p*y[k]}if(i>1){let x=this.#s[i-1];for(let p=0;p<u;p++)d[p]*=Zs(x[p])}l=f}}};var ea=n=>({policy:[Pe,n,n,Ye.length],value:[Pe,n,n,1]}),ta=400,st=25,tr=class{#t;#s;#e;#r;#i;#a;#u;#n=[];#o;#c=[];#l=new Float32Array(0);#f=0;#m=0;#h=new Float32Array(0);#d=new Uint8Array(0);#b=new Float32Array(0);#p=new Float32Array(0);#y=new Float32Array(0);#g=new Float32Array(0);#w=new Float32Array(0);#k=new Int32Array(0);#x=!1;constructor(e,t,r,s){this.#t=e,this.#e=s,this.#r=At(s.seed),this.#s=new $t(e,t,r,s.route,s.rules),this.#o=()=>new $t(null,t,r,s.route,s.rules);let a=ea(s.hidden);this.#i=new Xt(a.policy),this.#a=new Xt(a.value),this.#u=s.trail,this.follow(s.trail)}get route(){return this.#e.route}get places(){return[...this.#e.route.at,...this.#n.flatMap(e=>[e.full[O.POS],e.full[O.POS+1],e.full[O.POS+2]])]}#_(e){if(!(e<=this.#f)){this.#f=e,this.#h=new Float32Array(e*Pe),this.#d=new Uint8Array(e),this.#l=new Float32Array(e);for(let t of["p","v","w","ret","adv"]){let r=new Float32Array(e);t==="p"?this.#b=r:t==="v"?this.#p=r:t==="w"?this.#y=r:t==="ret"?this.#g=r:this.#w=r}this.#k=new Int32Array(e)}}follow(e){let t=this.#t,r=this.#s;this.#u=e;for(let l of this.#n)t.free(l.snap);this.#n=[],t.restore(null);let s=l=>{let i=new Float32Array(ft);return St(t.heap.buffer,t.carPointer(),i),{car:i,cp:l,at:r.along.i,full:Tt(t.heap.buffer,t.carPointer(),t.fx())}};t.step(0);let a=s(0);t.restore(null),a.full=Tt(t.heap.buffer,t.carPointer(),t.fx()),r.begin({...a,at:0},!1),this.#n.push({...a,at:0,tick:0,snap:null,tries:0,worth:0});let o=__tasMath.max(ta,__tasMath.ceil(e.length/90));for(;t.tick<e.length-o/2;){let l=t.step(e[t.tick]);if(l[11]&2)break;if(t.tick%20===0&&r.along.find(...Hn(l),12,60),t.tick%o)continue;let i=t.save();if(!i)break;r.along.find(...Hn(l),12,60),this.#n.push({...s(l[12]|l[13]<<8),tick:t.tick,snap:i,tries:0,worth:0})}}copy(){let e=this.#t,t=this.#s,{every:r}=this.#e.rules,s=this.#u,a=__tasMath.floor(s.length/r);this.#_(__tasMath.max(1,a)),e.restore(null),t.begin(this.#n[0],!1);let o=0,l=new Int32Array(Ye.length);for(;o<a&&t.end===0;o++){this.#h.set(t.sight,o*Pe),l.fill(0);for(let c=0;c<r;c++){let f=s[o*r+c],h=f&2&&!(f&8)?0:f&8&&!(f&2)?2:1;l[(f&1?0:f&4?2:1)*3+h]++}let u=0;for(let c=1;c<l.length;c++)l[c]>l[u]&&(u=c);this.#d[o]=u,t.replay(s,o*r,u),this.#y[o]=t.reward}let i=0;for(let u=o-1;u>=0;u--)this.#g[u]=i=this.#y[u]+this.#e.gamma*i;return this.#m=o,this.#x=!0,o}async drive(e,t,r,s){let a=this.#s,o=this.#t,l=this.#e,i=this.#i.count,u=this.#r,c=new Float32Array(Ye.length);this.#_(t+1),this.#x=!1;let f={decisions:0,ticks:0,episodes:0,finished:0,lost:0,reward:0,far:0,run:null,solo:null,sum:0,sum2:0},h=0;for(;h<t;){let m=r?this.#n[0]:this.#A();o.restore(m.snap),a.begin(m,m.tick>0);let y=h;for(;a.end===0&&h<t;){this.#h.set(a.sight,h*Pe);let p=this.#i.run(e,0,a.sight),_=r?zr(p):qn(p,u,c);if(r&&Dr(p,c),this.#d[h]=_,this.#b[h]=__tasMath.log(c[_]+1e-12),this.#p[h]=this.#a.run(e,i,a.sight)[0]*st,a.act(_),this.#y[h]=a.reward,f.reward+=a.reward,h++,(h&7)===0){let k=s();k&&await k}}let d=a.end===0||a.end===3?this.#a.run(e,i,a.sight)[0]*st:0,x=0;for(let p=h-1;p>=y;p--)x=this.#y[p]+l.gamma*d-this.#p[p]+l.gamma*l.lambda*x,this.#w[p]=x,this.#g[p]=x+this.#p[p],d=this.#p[p];if(f.episodes++,f.ticks+=a.n,a.end===1&&f.finished++,a.end===2&&f.lost++,m.tries++,m.worth=m.worth*.9+(a.end===2?0:.1),f.far=__tasMath.max(f.far,a.along.s),a.end!==0){let p=a.end===1?m.tick+a.n:-1,_=a.along.s,k=b=>!b||(p>=0?b.finish<0||p<b.finish:b.finish<0&&_>b.along);if(k(f.run)||!m.tick&&k(f.solo)){let b=new Uint8Array(m.tick+a.n);b.set(this.#u.subarray(0,m.tick)),b.set(a.keys.subarray(0,a.n),m.tick);let w={keys:b,finish:p,along:_,from:m.tick};k(f.run)&&(f.run=w),!m.tick&&k(f.solo)&&(f.solo=w)}}if(r)break}this.#m=r?0:h;for(let m=0;m<this.#m;m++)f.sum+=this.#w[m],f.sum2+=this.#w[m]*this.#w[m];return f.decisions=h,f}#A(){let e=this.#r,t=this.#n,r=t[0],s=-1/0;if(e()<=this.#e.fresh||t.length<2)return r;for(let a=0;a<4;a++){let o=t[Ce(e,1,t.length-1)],l=e()*(1.2-o.worth)+1/(1+o.tries);l>s&&(s=l,r=o)}return r}async onGpu(e,t){let r=this.#t,s=500,a=new Float32Array(t*Ee),o=__tasMath.min(24,this.#n.length),l=[];for(let c=0;c<t;c++)a.set(this.#n[__tasMath.floor(c%o*this.#n.length/o)].full,c*Ee);for(let c=0;c<o;c++){r.restore(this.#n[__tasMath.floor(c*this.#n.length/o)].snap);for(let h=0;h<s;h++)r.step(1);let f=new Float32Array(ft);St(r.heap.buffer,r.carPointer(),f),l.push(f)}this.#c=[];for(let c=0;c<2;c++)this.#c.push({gpu:await e(a.slice(),c),lanes:Array.from({length:t},()=>({env:this.#o(),start:null}))});let i=await this.#c[0].gpu.step(new Uint32Array(t).fill(1),s,[],null),u=l.map((c,f)=>__tasMath.hypot(...[0,1,2].map(h=>c[h]-i[f*Ee+h]))).sort((c,f)=>c-f);return u[u.length>>1]}async practise(e,t,r){let s=this.#c[0].lanes.length,a=s*this.#c.length,o=__tasMath.max(8,__tasMath.ceil(t/a)),l=this.#e.rules.every,i={decisions:a*o,ticks:a*o*l,episodes:0,finished:0,lost:0,reward:0,far:0,run:null,solo:null,sum:0,sum2:0};return this.#_(a*o),this.#x=!1,this.#l.fill(NaN),this.#m=a*o,await Promise.all(this.#c.map((u,c)=>this.#v(e,u.gpu,u.lanes,c*s*o,o,i,r))),i}async#v(e,t,r,s,a,o,l){let i=r.length,u=this.#e,c=this.#i.count,f=this.#r,h=u.rules.every,m=this.#l,y=new Float32Array(Ye.length),d=[],x=[],p=_=>{let k=this.#A(),b=r[_];b.start=k,b.env.begin(k,k.tick>0),d.push(_),x.push(k.full)};for(let _=0;_<i;_++)r[_].start||p(_);for(let _=0;_<a;_++){let k=new Uint32Array(i);for(let A=0;A<i;A++){let v=s+_*i+A,$=r[A].env;this.#h.set($.sight,v*Pe);let R=qn(this.#i.run(e,0,$.sight),f,y);this.#d[v]=R,this.#b[v]=__tasMath.log(y[R]+1e-12),this.#p[v]=this.#a.run(e,c,$.sight)[0]*st,k[A]=Ye[R]}let b=null;d.length&&(b=new Float32Array(d.length*Ee),x.forEach((A,v)=>b.set(A,v*Ee)));let w=t.step(k,h,d,b);d=[],x=[];let g=await w;for(let A=0;A<i;A++){let v=s+_*i+A,$=r[A],R=$.env;if(R.arrive(this.#d[v],g,A*Ee),(!Number.isFinite(R.reward)||!Number.isFinite(R.car[0]))&&(R.reward=0,R.end=2,R.sight.fill(0)),this.#y[v]=R.reward,o.reward+=R.reward,o.far=__tasMath.max(o.far,R.along.s),R.end===0)continue;m[v]=R.end===3?this.#a.run(e,c,R.sight)[0]*st:0,o.episodes++,R.end===1&&o.finished++,R.end===2&&o.lost++;let z=$.start;z.tries++,z.worth=z.worth*.9+(R.end===2?0:.1),p(A)}await l()}if(d.length){let _=new Float32Array(d.length*Ee);x.forEach((k,b)=>_.set(k,b*Ee)),await t.step(new Uint32Array(i),0,d,_)}for(let _=0;_<i;_++){let k=this.#a.run(e,c,r[_].env.sight)[0]*st,b=0;for(let w=a-1;w>=0;w--){let g=s+w*i+_,A=m[g];A===A&&(k=A,b=0),b=this.#y[g]+u.gamma*k-this.#p[g]+u.gamma*u.lambda*b,this.#w[g]=b,this.#g[g]=b+this.#p[g],k=this.#p[g],o.sum+=b,o.sum2+=b*b}}}lessons(){let e=this.#m;return{n:e,x:this.#h.slice(0,e*Pe),a:this.#d.slice(0,e),p:this.#b.slice(0,e),adv:this.#w.slice(0,e),ret:this.#g.slice(0,e).map(t=>t/st)}}grad(e){let t=this.#m,r=e.w,s=this.#i.count,a=new Float32Array(s+this.#a.count),o=Ye.length,l=new Float32Array(o),i=new Float32Array(o),u=new Float32Array(1),c=this.#k;if(e.part===0){let y=At(this.#e.seed*31+e.pass);for(let d=0;d<t;d++)c[d]=d;for(let d=t-1;d>0;d--){let x=__tasMath.floor(y()*(d+1)),p=c[d];c[d]=c[x],c[x]=p}}let f=__tasMath.floor(t*e.part/e.parts),h=__tasMath.floor(t*(e.part+1)/e.parts),m={g:a,n:h-f,loss:0,value:0,entropy:0,kl:0,right:0};if(e.kind==="ppo"&&this.#x)throw new Error("Nothing was driven yet");for(let y=f;y<h;y++){let d=c[y],x=this.#d[d];Dr(this.#i.run(r,0,this.#h,d*Pe),l);let p=0;for(let w=0;w<o;w++)p-=l[w]*__tasMath.log(l[w]+1e-12);let _=__tasMath.log(l[x]+1e-12),k;if(e.kind==="copy")k=-1,m.loss-=_;else{let w=(this.#w[d]-e.mean)/e.dev,g=__tasMath.exp(__tasMath.min(20,_-this.#b[d]));k=(w>0?g>1+e.clip:g<1-e.clip)?0:-w*g,m.loss-=__tasMath.min(w*g,w*__tasMath.max(1-e.clip,__tasMath.min(1+e.clip,g))),m.kl+=g-1-(_-this.#b[d])}for(let w=0;w<o;w++)i[w]=k*((w===x?1:0)-l[w])+e.entropy*l[w]*(__tasMath.log(l[w]+1e-12)+p);this.#i.back(r,a,0,i),m.entropy+=p,zr(l)===x&&m.right++;let b=this.#a.run(r,s,this.#h,d*Pe)[0]-this.#g[d]/st;m.value+=b*b,u[0]=__tasMath.max(-1,__tasMath.min(1,b)),this.#a.back(r,a,s,u)}return m}},er=new Float64Array(8);function Hn(n){let e=new DataView(n.buffer,n.byteOffset,n.byteLength),t=(n[11]&2?15:12)+2;for(let r=0;r<3;r++)er[r]=e.getFloat32(t+r*4,!0);return[er[0],er[1],er[2]]}function zr(n){let e=0;for(let t=1;t<n.length;t++)n[t]>n[e]&&(e=t);return e}function Dr(n,e){let t=-1/0,r=0;for(let s=0;s<n.length;s++)n[s]>t&&(t=n[s]);for(let s=0;s<n.length;s++)r+=e[s]=__tasMath.exp(n[s]-t);for(let s=0;s<n.length;s++)e[s]/=r}function qn(n,e,t){Dr(n,t);let r=e();for(let s=0;s<t.length;s++)if((r-=t[s])<0)return s;return zr(t)}var Or=[12,15,18,21,25,29,33,38,43,48,54,60,67,75,83,92,102,113,125,138],ra=1.03,na=.6,sa=80,aa=7,ts=14,oa=8e-4,rs=3,ia=75,la=28,Gr=.8,ua=3,ca=2,fa=new Set([19,20,21,22,26,27,28,29,45,46,47,48,53,54,58,59,61,62,63,64,68,69,70,71,72,73,85,86,87,88,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115,116,130,131,132,133,140,141,144,151,152,153,154,155,168,169,174,175,176,177,178,179,180,181,182,183,184,185,186,187,188]),Nr=3.5,Kn=26,Wr=1.5,ha=4,ma=1500,pa=400,da=24,ba=15e3,ya=12,wa=12,ga=60,Hr=__tasMath.PI/180,rr=40,xa=12,_a=17,qr=[8,20],ka=1.8,Aa=1,ns=160,dt=[7,14,29,41,61,86,116,155,192,232,272,330,395];function va(n){let e=1/__tasMath.max(1e-5,__tasMath.abs(n));if(e<=dt[0])return 6;for(let t=1;t<dt.length;t++)if(e<dt[t])return __tasMath.max(6,(t-1+(e-dt[t-1])/(dt[t]-dt[t-1]))*50/3.6);return ns}var Vn=(n,e)=>e<n?rr*.09*(n-e)**2/(2*n):0,Ea=[1,0,3,2,7,6,5,4],jn=[1,-1,0,0,1,1,-1,-1],Yn=[0,0,1,-1,1,-1,1,-1],Kr=class{constructor(){this.k=[];this.v=[]}push(e,t){let r=this.k,s=this.v,a=r.length;for(r.push(e),s.push(t);a>0;){let o=a-1>>1;if(r[o]<=e)break;r[a]=r[o],s[a]=s[o],a=o}r[a]=e,s[a]=t}pop(){let e=this.k,t=this.v,r=t[0],s=e.pop(),a=t.pop(),o=e.length;if(o){let l=0;for(;;){let i=2*l+1;if(i>=o||(i+1<o&&e[i+1]<e[i]&&i++,e[i]>=s))break;e[l]=e[i],t[l]=t[i],l=i}e[l]=s,t[l]=a}return r}};function Ia(n,e,t,r,s,a,o,l=.3){let i=[(n.min[0]+n.max[0])/2,(n.min[1]+n.max[1])/2,(n.min[2]+n.max[2])/2],u=[e-i[0],t-i[1],r-i[2]],c=[s-e,a-t,o-r],f=0,h=1;for(let m=0;m<3;m++){let y=u[m],d=c[m],x=(n.max[m]-n.min[m])/2;if(n.turn){let k=n.turn.r;y=k[m]*u[0]+k[3+m]*u[1]+k[6+m]*u[2],d=k[m]*c[0]+k[3+m]*c[1]+k[6+m]*c[2],x=n.turn.half[m]}if(x+=x>4?-.8:l,__tasMath.abs(d)<1e-9){if(y>x||y<-x)return!1;continue}let p=(-x-y)/d,_=(x-y)/d;if(p>_&&([p,_]=[_,p]),f=__tasMath.max(f,p),h=__tasMath.min(h,_),f>h)return!1}return!0}function Ma(n){let e=n.length>32?60:.001,t=new Map;return n.forEach((r,s)=>{let a=e<1?String(s):[0,1,2].map(l=>__tasMath.floor((r.min[l]+r.max[l])/2/e)).join(),o=t.get(a);o||t.set(a,o={min:[...r.min],max:[...r.max],gates:[]}),o.gates.push(r);for(let l=0;l<3;l++)o.min[l]=__tasMath.min(o.min[l],r.min[l]),o.max[l]=__tasMath.max(o.max[l],r.max[l])}),[...t.values()]}function Jn(n,e,t,r,s,a,o){for(let l of n){if(__tasMath.max(e,s)<l.min[0]-1||__tasMath.min(e,s)>l.max[0]+1||__tasMath.max(t,a)<l.min[1]-1||__tasMath.min(t,a)>l.max[1]+1||__tasMath.max(r,o)<l.min[2]-1||__tasMath.min(r,o)>l.max[2]+1)continue;let i=l.gates.find(u=>Ia(u,e,t,r,s,a,o));if(i)return i}}var nr=class{constructor(e,t){this.p=[];this.next=new Int32Array(8*4096).fill(-3);this.kind=[];this.#t=new Int32Array(1<<19).fill(-1);this.#s=new Int32Array(4096);this.#e=new Float32Array(3);this.#r=new Float32Array(3);this.#i=new Float32Array(3);this.#a=new Int32Array(1);this.jumps=new Map;this.#o=!1;this.rays=e,this.#u=t.map(r=>r.id)}#t;#s;#e;#r;#i;#a;#u;get size(){return this.kind.length}node(e,t,r,s,a,o,l){let i=e/2,u=t/2,c=r/2,f=__tasMath.floor(i),h=__tasMath.floor(u),m=__tasMath.floor(c),y=i-f<.5?-1:1,d=u-h<.5?-1:1,x=c-m<.5?-1:1,p=this.p,_=-1,k=1.1*1.1;for(let g=0;g<8;g++)for(let A=this.#t[this.#n(f+(g&1?y:0),h+(g&2?d:0),m+(g&4?x:0))];A>=0;A=this.#s[A]){let v=A*6,$=p[v]-e,R=p[v+1]-t,z=p[v+2]-r,E=$*$+R*R+z*z;E<k&&p[v+3]*s+p[v+4]*a+p[v+5]*o>.8&&(k=E,_=A)}if(_>=0)return _;if(this.rays.cast(e+s*.12,t+a*.12,r+o*.12,s,a,o,1.05)<1.05)return-1;let b=this.size;if(b>=5e5)return-1;if(this.p.push(e,t,r,s,a,o),this.kind.push(l<0?2:fa.has(this.#u[l])?1:0),this.next.length<(b+1)*8){let g=new Int32Array(this.next.length*2).fill(-3);g.set(this.next),this.next=g}if(this.#s.length<=b){let g=new Int32Array(this.#s.length*2);g.set(this.#s),this.#s=g}let w=this.#n(f,h,m);return this.#s[b]=this.#t[w],this.#t[w]=b,b}#n(e,t,r){return(__tasMath.imul(e,73856093)^__tasMath.imul(t,19349663)^__tasMath.imul(r,83492791))&this.#t.length-1}step(e,t){let r=e*8+t;if(this.next[r]!==-3)return this.next[r];let s=this.#c(e,t);if(this.next[r]=s,s>=0&&this.#o){let a=s*8+Ea[t];this.next[a]===-3&&(this.next[a]=e)}return s}#o;#c(e,t){let r=this.p,s=e*6,a=this.#e,o=this.rays,l=r[s],i=r[s+1],u=r[s+2],c=r[s+3],f=r[s+4],h=r[s+5],m=__tasMath.abs(c),y=__tasMath.abs(f),d=__tasMath.abs(h),x=y>=m*.98&&y>=d*.98?1:m>=d?0:2,p=jn[t]*2,_=Yn[t]*2,k=0,b=0,w=0,g=0,A=0,v=0;x===1?(k=p,w=_,A=f>0?1:-1,b=-(c*k+h*w)/f):x===0?(b=p,w=_,g=c>0?1:-1,k=-(f*b+h*w)/c):(k=p,b=_,v=h>0?1:-1,w=-(c*k+f*b)/h);let $=l+k,R=i+b,z=u+w,E=1.5,P=o.cast($+g*E,R+A*E,z+v*E,-g,-A,-v,E+1.6,a,this.#a);if(P>E+.1){let fe=g?0:.06,te=A?0:.06,D=v?0:.06,Y=this.#i,W=this.#a[0],ae=o.cast($+fe+g*E,R+te+A*E,z+D+v*E,-g,-A,-v,E+1.6,Y,this.#a);ae<P-.1?(P=ae,a.set(Y)):this.#a[0]=W}if(!(P<1/0))return this.#l(l,i,u,c,f,h,k,b,w)?-2:-1;E-=P;let U=a[0],M=a[1],I=a[2],C=this.#a[0],T=$+g*E,F=R+A*E,G=z+v*E,X=T-l,L=F-i,N=G-u,H=X*c+L*f+N*h,Q=-(X*U+L*M+N*I);if(c*U+f*M+h*I<.55)return this.#l(l,i,u,c,f,h,k,b,w)?-2:-1;let V=__tasMath.min(__tasMath.abs(H),__tasMath.abs(Q));if(V>.35&&H>0)return-2;if(V>.35)return-1;if(this.#m(e,k,b,w)||this.#f(l,i,u,c,f,h,T,F,G,U,M,I))return-2;let Z=this.node(T,F,G,U,M,I,C),le=Z*6;return this.#o=Z>=0&&__tasMath.abs(r[le]-T)+__tasMath.abs(r[le+1]-F)+__tasMath.abs(r[le+2]-G)<.1&&c*U+f*M+h*I>.99,Z<0?-2:Z===e?-1:Z}along(e,t,r){let s=e*6,a=this.p,o=a[s+3],l=a[s+4],i=a[s+5],u=__tasMath.abs(o),c=__tasMath.abs(l),f=__tasMath.abs(i),h=jn[t],m=Yn[t],y=h,d=m,x=m;return c>=u*.98&&c>=f*.98?d=-(o*h+i*m)/l:u>=f?(d=h,y=-(l*h+i*m)/o):x=-(o*h+l*m)/i,(y*r[0]+d*r[1]+x*r[2])/__tasMath.hypot(y,d,x)}narrow(e,t){for(let r=0;r<8;r++)if(__tasMath.abs(this.along(e,r,t))<.75&&this.step(e,r)>=0)return!1;return!0}goesOn(e,t){let r=this.p,s=e*6,a=new Set([e]),o=[e];for(;o.length&&a.size<1200;){let l=[];for(let i of o)for(let u=0;u<4;u++){let c=this.step(i,u);if(c<0||a.has(c))continue;a.add(c);let f=r[c*6]-r[s],h=r[c*6+1]-r[s+1],m=r[c*6+2]-r[s+2],y=f*t[0]+h*t[1]+m*t[2];if(!(y<-14)){if(y>-4&&f*f+h*h+m*m>Kn*Kn)return!0;l.push(c)}}o=l}return!1}#l(e,t,r,s,a,o,l,i,u){return this.rays.cast(e+s*.6,t+a*.6,r+o*.6,l,i,u,1)<1}#f(e,t,r,s,a,o,l,i,u,c,f,h){let m=this.rays;for(let y of s*c+a*f+o*h>.995?[.6,.3]:[.6]){let d=e+s*y,x=t+a*y,p=r+o*y;if(m.cast(d,x,p,l+c*y-d,i+f*y-x,u+h*y-p,1)<1)return!0}return!1}#m(e,t,r,s){let a=this.#i,o=this.p,l=e*6;return this.rays.cast(o[l]+o[l+3]*.25,o[l+1]+o[l+4]*.25,o[l+2]+o[l+5]*.25,t,r,s,1,a)<1&&a[0]*t+a[1]*r+a[2]*s<-.3*__tasMath.hypot(t,r,s)&&a[0]*o[l+3]+a[1]*o[l+4]+a[2]*o[l+5]<.45}#h(e,t,r,s,a,o,l,i,u,c){let f=this.rays,h=(a*u-o*i)*Gr,m=(o*l-s*u)*Gr,y=(s*i-a*l)*Gr,d=e+s*.4,x=t+a*.4,p=r+o*.4;for(let _=0;_<c.length;_+=3){let k=c[_]-d,b=c[_+1]-x,w=c[_+2]-p;if(f.cast(d+h,x+m,p+y,k,b,w,1)<1||f.cast(d-h,x-m,p-y,k,b,w,1)<1||_<6&&f.cast(d-s*.25,x-a*.25,p-o*.25,k,b,w,1,this.#e)<1&&this.#e[0]*l+this.#e[1]*i+this.#e[2]*u<-.4)return!1;d=c[_],x=c[_+1],p=c[_+2]}return!0}flights(e,t,r,s,a,o){let l=e*512+__tasMath.round((t+1)*3.5)*64+__tasMath.round((r+1)*3.5)*8+__tasMath.round((s+1)*3.5),i=this.jumps.get(l);i||this.jumps.set(l,i=[]);let u=this.p,c=e*6,f=this.#r,h=this.rays,m=[];for(let y=0;y<Or.length&&Or[y]<=o;y++){let d=Or[y];if(d<a)continue;if(i[y]!==void 0){i[y]&&m.push(i[y]);continue}i[y]=null;let x=u[c]+u[c+3]*.4,p=u[c+1]+u[c+4]*.4,_=u[c+2]+u[c+5]*.4,k=t*d,b=r*d,w=s*d,g=[];for(let A=0,v=0;A<aa;A+=v){v=rs/(d+__tasMath.abs(b));let $=1-.116*v,R=b*$-(ts+oa*(k*k+b*b+w*w))*v,z=k*v,E=.5*(b+R)*v,P=w*v,U=h.cast(x,p,_,z,E,P,1,f,this.#a);if(U<=1){let M=-(k*f[0]+b*f[1]+w*f[2]);if(M>ia||A<.1||f[1]<.35&&M>.35*d)break;let I=x+z*U,C=p+E*U,T=_+P*U;if(g.length<6&&this.#m(e,t*2,r*2,s*2))break;let F=this.node(I,C,T,f[0],f[1],f[2],this.#a[0]);F>=0&&F!==e&&this.#h(u[c],u[c+1],u[c+2],u[c+3],u[c+4],u[c+5],t,r,s,g)&&m.push(i[y]={to:F,barely:y>0&&i[y-1]===null,cost:__tasMath.hypot(I-u[c],C-u[c+1],T-u[c+2])*1.15+30+2*__tasMath.max(0,M-la),v:d,path:g});break}if(x+=z,p+=E,_+=P,k*=$,b=R,w*=$,g.push(x,p,_),p<-5)break}}return m}};function Qn(n,e){e=__tasMath.max(e,n.cost.length*2);let t=new Float32Array(e),r=new Float32Array(e).fill(1/0),s=new Int32Array(e).fill(-1),a=new Uint8Array(e);r.set(n.cost),t.set(n.v),s.set(n.prev),a.set(n.done),n.cost=r,n.v=t,n.prev=s,n.done=a}var Zn=3;function es(n,e,t){let r=t.get(e);if(r!==void 0)return r;r=Zn;for(let s=0;s<4&&r>0;s++){let a=e;for(let o=1;o<=Zn;o++)if(a=n.step(a,s),a<0){r=__tasMath.min(r,o-1);break}}return t.set(e,r),r}function ss(n,e,t,r,s,a={},o={}){let l=performance.now(),i=o.ms??2e4,u=(o.jumpCost??30)-30,c=o.ground??ua,f=o.fast??0,h=o.guess??1,m=o.off??0;if(a.legs=a.jumps=0,!t.length)return a.why="no finish",null;let y=new Float32Array(3),d=new Int32Array(1),x=n.rays.cast(r.x,r.y+.8,r.z,0,-1,0,400,y,d),p=x<1/0?n.node(r.x,r.y+.8-x,r.z,y[0],y[1],y[2],d[0]):-1;if(p<0)return a.why="start",null;let _=x-.8,k=new Map,b=n.p,w=[],g=[...e.filter(M=>M.length),t],A=new Map([[p,0]]),v=(M,I,C)=>{for(;C>0;C--){let T=w[M].prev[I];if(T<0&&(M===0||(T=w[--M].ends.get(I)?.prev??-1,T<0)))return I;I=T}return I},$=[A],R=g.map(()=>new Set),z=0;for(let M=0;M<g.length;M++){A=$[M];let I=g[M],C=Ma(I),T=i-(performance.now()-l),F=null,G=0;for(let[X,L,N,H,Q]of[[Wr,!1,.4,1,1],[Wr*2,!1,.6,1.25,3],[Wr*2,!0,1,1,3]]){let V=performance.now(),Z=__tasMath.max(ma,T*N/__tasMath.max(1,(g.length-M)*.5));G=0;let le=ba*Q,fe=le*2,te=le/6,D={cost:new Float32Array(0),v:new Float32Array(0),prev:new Int32Array(0),done:new Uint8Array(0),flight:new Map,ends:new Map};Qn(D,n.size+4096),w[M]=D;let Y=(J,j)=>{let S=j*6,q=b[S],B=b[S+1],ue=b[S+2],ee=__tasMath.max(J.min[0]-q,0,q-J.max[0]),re=__tasMath.max(J.min[1]-B,0,B-J.max[1]),ne=__tasMath.max(J.min[2]-ue,0,ue-J.max[2]);return ee*ee+re*re+ne*ne},W=J=>{let j=1/0;for(let S of C)j=__tasMath.min(j,Y(S,J));return X*h*j**.5},ae=new Kr;for(let[J,j]of A)D.cost[J]=j,D.prev[J]=-1,D.v[J]=M>0?w[M-1].ends.get(J).v:_>3?__tasMath.min(60,(2*ts*_)**.5):0,ae.push(j+W(J),J);let de=1/0,he=new Set,Le=J=>{let j=D.prev[J],S=D.flight.get(J);if(j<0){let ne=M>0?w[M-1].ends.get(J):void 0;if(!ne)return J===p?[...s]:null;j=ne.prev,S=ne.flight??void 0}for(let ne=1;ne<ha&&!S;ne++){let me=D.prev[j]??-1;if(me<0||(S=D.flight.get(j)))break;j=me}let q=S&&S.path.length>=6?S.path.slice(-3):[b[j*6],b[j*6+1],b[j*6+2]],B=b[J*6]-q[0],ue=b[J*6+1]-q[1],ee=b[J*6+2]-q[2],re=__tasMath.hypot(B,ue,ee)||1;return[B/re,ue/re,ee/re]},ke=(J,j,S,q,B)=>{j>=D.cost.length&&Qn(D,n.size+4096);let ue,ee=J*6,re=j*6;if(B){let ne=[b[ee],b[ee+1]+.4,b[ee+2],...B.path,b[re],b[re+1]+.4,b[re+2]];for(let me=3;me<ne.length&&!ue;me+=3)ue=Jn(C,ne[me-3],ne[me-2]+.3,ne[me-1],ne[me],ne[me+1]+.3,ne[me+2])}else ue=Jn(C,b[ee]+b[ee+3]*.6,b[ee+1]+b[ee+4]*.6,b[ee+2]+b[ee+5]*.6,b[re]+b[re+3]*.6,b[re+1]+b[re+4]*.6,b[re+2]+b[re+5]*.6);if(ue){if(R[M].has(ue)||R[M].has(j)||S>=(D.ends.get(j)?.cost??1/0))return;D.ends.set(j,{prev:J,cost:S,v:q,flight:B,gate:ue}),de=__tasMath.min(de,S),We=R[M].size?pa:15+.06*(de-Be);return}D.done[j]||S>=D.cost[j]||(D.cost[j]=S,D.prev[j]=J,D.v[j]=q,B?D.flight.set(j,B):D.flight.delete(j),ae.push(S+W(j),j))},Be=1/0;for(let J of A.values())Be=__tasMath.min(Be,J);let We=0;for(;ae.k.length&&!(ae.k[0]>de+We);){let J=ae.pop();if((++G&255)===0&&(performance.now()-V>Z||performance.now()-l>i))break;let j=J<0,S=j?-J-1:J,q=D.cost[S],B=Le(S);if(j){if(!B||n.kind[S]&&--te<0)continue;let ge=S*6,ye=`${__tasMath.floor(b[ge]/Nr)},${__tasMath.floor(b[ge+1]/Nr)},${__tasMath.floor(b[ge+2]/Nr)},${__tasMath.round(__tasMath.atan2(B[0],B[2])/(30*Hr))}`;if(he.has(ye)||(he.add(ye),!L&&n.narrow(S,B)))continue;let wt=m&&(B[1]>.8||n.goesOn(S,B))?m:0,xe=L?__tasMath.max(30,__tasMath.min(130,(28*(q+5))**.5)):__tasMath.max(18,D.v[S]*ra*H),at=S*6,He=b[at+3],Qe=b[at+4],Ie=b[at+5],Re=He*B[0]+Qe*B[1]+Ie*B[2],Ae=__tasMath.sqrt(1-__tasMath.min(.99,Re*Re));B[0]=(B[0]-He*Re)/Ae,B[1]=(B[1]-Qe*Re)/Ae,B[2]=(B[2]-Ie*Re)/Ae;for(let Me of n.kind[S]?[0]:[0,-20*Hr,20*Hr]){let gt=__tasMath.cos(Me),ze=__tasMath.sin(Me),ve=Qe*B[2]-Ie*B[1],Se=Ie*B[0]-He*B[2],De=He*B[1]-Qe*B[0];for(let _e of n.flights(S,B[0]*gt+ve*ze,B[1]*gt+Se*ze,B[2]*gt+De*ze,L?0:D.v[S]*na,xe)){let qe=o.avoid?.[_e.to]??0;ke(S,_e.to,q+_e.cost+(_e.barely?sa:0)+u+wt+qe+(Me?6:0)+Vn(D.v[S],_e.v),__tasMath.min(D.v[S],_e.v),_e)}}continue}if(D.done[S]||(D.done[S]=1,n.kind[S]===2?--le<0:n.kind[S]===1&&--fe<0))continue;let ue=!1,ee=-1,re=D.v[S],ne=qr.map(ge=>v(M,S,ge)),me=ne.map((ge,ye)=>v(M,ge,qr[ye])),us=C.some(ge=>Y(ge,S)<40);for(let ge=0;ge<8;ge++){let ye=n.step(S,ge);if(ye===-1&&(ue=!0,B&&(ee=__tasMath.max(ee,n.along(S,ge,B)))),ye<0||D.done[ye]&&!us)continue;let wt=S*6,xe=ye*6,at=b[xe]-b[wt],He=b[xe+1]-b[wt+1],Qe=b[xe+2]-b[wt+2],Ie=__tasMath.hypot(at,He,Qe)||.001,Re=b[xe+4],Ae=q+Ie*(1+1.6/(1+es(n,ye,k))**2)*(n.kind[ye]===2?c:n.kind[ye]===1?ca:1)*(Re>.6?1:Re>0?1.35:1.6);if(B){let ve=(at*B[0]+He*B[1]+Qe*B[2])/Ie;ve<.3&&(Ae+=ya*(.3-ve))}if(M===0){let ve=p*6,Se=b[xe]-b[ve],De=b[xe+1]-b[ve+1],_e=b[xe+2]-b[ve+2],qe=__tasMath.hypot(Se,De,_e);qe<wa&&(Ae+=ga*__tasMath.max(0,.75-(Se*s[0]+De*s[1]+_e*s[2])/(qe||1)))}Ae+=o.avoid?.[ye]??0;let Me=__tasMath.sqrt(__tasMath.max(9,re*re+2*(20.5-.116*re-10*He/Ie)*Ie)),gt=ka+Aa*es(n,ye,k),ze=ns;for(let ve=0;ve<qr.length;ve++){let Se=ne[ve]*6,De=me[ve]*6;if(Se===De)break;let _e=b[Se]-b[De],qe=b[Se+1]-b[De+1],cr=b[Se+2]-b[De+2],fr=b[xe]-b[Se],hr=b[xe+1]-b[Se+1],mr=b[xe+2]-b[Se+2],xt=__tasMath.hypot(_e,qe,cr)||1,_t=__tasMath.hypot(fr,hr,mr)||1,Jr=(xt+_t)/2,cs=__tasMath.acos(__tasMath.max(-1,__tasMath.min(1,(_e*fr+qe*hr+cr*mr)/(xt*_t)))),fs=__tasMath.abs((fr/_t-_e/xt)*b[xe+3]+(hr/_t-qe/xt)*Re+(mr/_t-cr/xt)*b[xe+5]);ze=__tasMath.min(ze,va(__tasMath.max(0,cs-fs-2*gt/Jr)/Jr))}Me>ze&&(Ae+=Vn(Me,ze),Me=ze),!(!L&&Re<.3&&Me<(Re<-.3?_a:xa))&&(Me<rr?Ae+=.5*Ie*(rr/__tasMath.max(8,Me)-1):f&&(Ae-=(Ae-q>Ie?Ie:Ae-q)*(1-(rr/Me)**f)),ke(S,ye,Ae,Me,null))}ue&&ee>.85&&ae.push(q+30+u+W(S),-S-1)}if(D.ends.size){F=new Map([...D.ends].map(([J,j])=>[J,j.cost]));break}if(performance.now()-l>i)break}if(a.nodes=n.size,!F&&M>0&&z++<da&&performance.now()-l<i){let X=new Set([...w[M-1].ends.values()].map(L=>L.gate));if(X.size<g[M-1].length-[...R[M-1]].filter(L=>typeof L!="number").length)for(let L of X)R[M-1].add(L);else for(let L of w[M-1].ends.keys())R[M-1].add(L);R[M].clear(),M-=2;continue}if(!F)return a.why=`leg ${M} of ${g.length}, ${G} looked at, ${performance.now()-l>i?"out of time":"nowhere left"}`,null;a.legs=M+1,$[M+1]=A=F}let E=-1,P=1/0;for(let[M,I]of A)I<P&&(P=I,E=M);let U=[];for(let M=w.length-1;M>=0;M--){let I=w[M],C=M,T=I.ends.get(E);for(;E>=0;){let F=E*6,G=T?T.prev:I.prev[E];if(G<0&&M>0)break;let X={x:b[F],y:b[F+1],z:b[F+2],nx:b[F+3],ny:b[F+4],nz:b[F+5],air:!1,v:0,gate:C,node:E};C=-1,U.push(X);let L=T?T.flight:I.flight.get(E);if(T=void 0,L&&G>=0){a.jumps++;let N=L.path.length/3;for(let H=N-1;H>=0;H--)U.push({x:L.path[H*3],y:L.path[H*3+1]-.4,z:L.path[H*3+2],nx:0,ny:1,nz:0,air:!0,v:H===0?L.v:0,gate:-1,node:-1})}E=G}}if(_>3)for(let M=0;M<_;M+=rs)U.push({x:r.x,y:r.y-_+__tasMath.max(.1,M),z:r.z,nx:0,ny:1,nz:0,air:!0,v:0,gate:-1,node:-1});return U.reverse()}var Yr=self,pe=(n,e=[])=>Yr.postMessage(n,e),Pt=null,Ct=null,Ut=null,Lt=1,ir=0,lr=new Map,Sa=(n,e)=>new Promise((t,r)=>{lr.set(++ir,{ok:t,fail:r}),pe({tas:"gpuDo",n:ir,job:n,world:e},e?[e.nodes.buffer,e.tris.buffer]:[])}),as=(n,e,t,r,s,a,o)=>new Promise((l,i)=>{lr.set(++ir,{ok:l,fail:i}),pe({tas:"cars",n:ir,group:n,make:e,world:t,keys:r,ticks:s,at:a,states:o},[r.buffer,...o?[o.buffer]:[],...t?[t.nodes.buffer,t.tris.buffer]:[]])}),os=null,bt=0,yt=1,sr=0,Vr=()=>{},ls=null,ur=null,is=n=>ls??=Pt.rays(n),Je=()=>{if(!ur)throw new Error("The AI is not set up");return ur},ar=0,jr=()=>{let n=performance.now();ar||(ar=n);let e=n-ar;return e<20?null:(ar=0,new Promise(t=>setTimeout(t,Lt<1?e*(1/Lt-1):0)))},or=()=>{if(!Ut||!Ct)throw new Error("No track is loaded");return{machine:Ut,world:Ct}},Ta={init(n){let e=Yr.__nswsSimInternals;if(!e)throw new Error("The game physics did not load");Pt=new Jt(e,n.parts),Ut=new zt(e),pe({tas:"ready"})},track(n){if(ls=null,ur=null,Ct=Pt?.read(n.payload,!0)??null,!Ct||!Ut)return pe({tas:"track",why:"This track has no start, or it could not be read"});Ut.make(Ct.load),pe({tas:"track",why:""})},duty(n){Lt=__tasMath.min(1,__tasMath.max(.02,n.duty))},async gpu(n){let{machine:e,world:t}=or(),r=bt=n.id;yt=n.load;let s=a=>pe({tas:"gpu",id:r,picks:[],tries:0,ms:0,drift:-1,why:a});try{let a=os=new jt(Sa,e,t,Pt.parts,n.job);for(a.add([{keys:n.job.keys.slice(n.job.from,n.job.to),score:rn}]),sr=0;bt===r;){if(sr>n.want*2){await new Promise(i=>Vr=i);continue}let o=performance.now(),l=await a.round(n.want,yt,jr);if(bt!==r)break;sr+=l.picks.length,pe({tas:"gpu",id:r,picks:l.picks,tries:l.tries,ms:performance.now()-o,drift:a.drift,why:""}),l.picks.length||await new Promise(i=>setTimeout(i,0))}}catch(a){bt===r&&s(String(a?.message??a))}},elite(n){n.id===bt&&(os?.add(n.list),sr-=n.n,Vr())},gpuDid(n){let e=lr.get(n.n);lr.delete(n.n),n.why?e?.fail(new Error(n.why)):e?.ok(n.cars??n.out)},load(n){yt=n.load},way(){let{machine:n,world:e}=or(),t=e.start.position,r=e.start.quaternion,s={},a=ss(new nr(is(e),e.placed),e.groups,e.finish,t,[2*(r.x*r.z+r.y*r.w),2*(r.y*r.z-r.x*r.w),1-2*(r.x*r.x+r.y*r.y)],s);if(!a)return pe({tas:"way",route:null,why:s.why??""});let o=0,l=a.map((u,c)=>(o+=c?__tasMath.hypot(u.x-a[c-1].x,u.y-a[c-1].y,u.z-a[c-1].z):0)/.03),i=zn(a.length,(u,c)=>(c[0]=a[u].x+a[u].nx*.5,c[1]=a[u].y+a[u].ny*.5,c[2]=a[u].z+a[u].nz*.5,l[u]));pe({tas:"way",route:i,why:""})},ai(n){let{machine:e,world:t}=or();ur=new tr(e,t,is(t),n.job),pe({tas:"ai"})},copy(){pe({tas:"copy",n:Je().copy()})},async drive(n){let e=await Je().drive(n.w,n.decisions,n.exam,jr);pe({tas:"drive",got:e})},async aiGpu(n){let{world:e,machine:t}=or();yt=n.load;let r="",s=-1;try{let a=Je().places;s=await Je().onGpu(async(o,l)=>(await as(l,o,n.world&&!l?Ur(t,e,Pt.parts,a,90):null,new Uint32Array(n.cars),0,[],null),{step:async(i,u,c,f)=>{let h=performance.now(),m=await as(l,null,null,i,u,c,f);return yt<1&&await new Promise(y=>setTimeout(y,(performance.now()-h)*(1/yt-1))),m}}),n.cars)}catch(a){r=String(a?.message??a)}pe({tas:"aiGpu",drift:s,why:r})},async practise(n){pe({tas:"practise",got:await Je().practise(n.w,n.decisions,jr)})},lessons(){let n=Je().lessons();pe({tas:"lessons",got:n},[n.x.buffer,n.a.buffer,n.p.buffer,n.adv.buffer,n.ret.buffer])},async grad(n){let e=performance.now(),t=Je().grad(n.job),r=performance.now()-e;Lt<1&&await new Promise(s=>setTimeout(s,r*(1/Lt-1))),pe({tas:"grad",got:t},[t.g.buffer])},follow(n){Je().follow(n.trail),pe({tas:"follow"})},stop(){bt=0,Vr()}};Yr.__tasTake(n=>{let e=t=>pe({tas:"error",text:String(t?.message??t)});try{Ta[n.tas](n)?.catch(e)}catch(t){e(t)}});})();
