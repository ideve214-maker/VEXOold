/* M4.1 动态联网：登录后发帖必须等服务器确认才显示成功；演示数据仍只在本机。 */
/** 用本机时区把 UTC 时间戳（毫秒）格式化。服务端只存 UTC epoch，不存「刚刚」这类相对文案。 */
function fmtTime(ms, clock){
  if(ms==null||ms==='')return '';
  const n=typeof ms==='number'?ms:(typeof ms==='string'&&/^\d+$/.test(ms)?Number(ms):Date.parse(ms));
  if(!Number.isFinite(n))return typeof ms==='string'?ms:'';
  const nowMs=clock!=null?clock:(typeof now==='function'?now():Date.now());
  const d=Math.max(0,nowMs-n);
  if(d<60e3)return '刚刚';
  if(d<3600e3)return Math.floor(d/60e3)+' 分钟前';
  const dt=new Date(n), cur=new Date(nowMs);
  const hh=pad2(dt.getHours())+':'+pad2(dt.getMinutes());
  const sameDay=dt.getFullYear()===cur.getFullYear()&&dt.getMonth()===cur.getMonth()&&dt.getDate()===cur.getDate();
  if(sameDay)return '今天 '+hh;
  const yest=new Date(nowMs);yest.setDate(yest.getDate()-1);
  if(dt.getFullYear()===yest.getFullYear()&&dt.getMonth()===yest.getMonth()&&dt.getDate()===yest.getDate())return '昨天 '+hh;
  if(dt.getFullYear()===cur.getFullYear())return (dt.getMonth()+1)+'月'+dt.getDate()+'日 '+hh;
  return dt.getFullYear()+'年'+(dt.getMonth()+1)+'月'+dt.getDate()+'日';
}
function ago(ms, clock){return fmtTime(ms, clock)}

function rememberAuthor(a){
  if(!a||!a.id||!D.u)return;
  const me=SESSION&&SESSION.user&&Number(SESSION.user.id)===Number(a.id);
  if(me)return;
  const id=String(a.id);
  const l=(a.avatar&&a.avatar.letter)||[...String(a.displayName||a.username||'用')][0];
  const c=(a.avatar&&a.avatar.color)||'#3A3F46';
  D.u[id]=[a.displayName||a.username,a.username,l,c,'',a.vip?1:0,a.badge||''];
  /* 2.0.7：AI 内部账号标记（author.ai===true / badge==='internal'）记入 D.uai，供 isInternal 判断（分 AI/真人、私信拦截等逻辑用）；2026-11-29 fix5：头像「AI」角标已去掉，badge==='internal' 资料页仍显示「官方内部账号」 */
  D.uai=D.uai||{};if(a.ai===true||a.badge==='internal')D.uai[id]=a.ai===true?2:1;else delete D.uai[id];
  /* r10：别人的图片头像 / 背景（服务器返回 avatar.image、cover）。 */
  D.uph=D.uph||{};
  if(a.avatar&&Object.prototype.hasOwnProperty.call(a.avatar,'image'))D.uph[id]=a.avatar.image||'';
  /* 2.0.7 外部作者（id 以 ext: 开头）头像字段兼容：avatar.image → avatar.url → avatar（字符串）→ avatarUrl → avatar_url；都没有时显示首字母头像 */
  if(id.startsWith('ext:')){const av0=a.avatar,o=av0&&typeof av0==='object'?av0:null;/* 服务端 2.1.0：avatar.path 是相对代理地址（App 里用 apiUrl 拼成完整地址，不依赖服务器配置的公网域名），avatar.fallback 是字母头像 */const pick=(o&&o.path)||(o&&(o.image||o.url))||(typeof av0==='string'&&av0)||a.avatarUrl||a.avatar_url||(o&&o.fallback)||'';D.uph[id]=String(pick||'');if(o&&o.fallback){D.ufb=D.ufb||{};D.ufb[id]=String(o.fallback)}}
  if(Object.prototype.hasOwnProperty.call(a,'cover')){D.ubg=D.ubg||{};D.ubg[id]=a.cover||''}
}
function adoptPost(p){
  rememberAuthor(p.author);
  const me=SESSION&&SESSION.user&&p.author&&Number(SESSION.user.id)===Number(p.author.id);
  const o={id:p.id,a:me?'me':String(p.author.id),at:p.createdAt,t:ago(p.createdAt),x:p.text,r:p.reactions||[0,0,0,0,0,0],m:p.myReaction==null?-1:p.myReaction,src:'net',edited:!!p.edited,commentCount:p.commentCount,aud:p.audience||'public',audience:p.audience||'public'};if(p.audienceLabel)o.audienceLabel=p.audienceLabel;if(typeof p.isPublic==='boolean')o.isPublic=p.isPublic;if(p.mood)o.mood=p.mood;if(p.location)o.location=p.location;if(p.tagged)o.tagged=p.tagged;if(p.media)o.media=p.media;if(p.poll)o.poll=p.poll;if(p.activity)o.activity=p.activity;if(p.hashtags)o.hashtags=p.hashtags;if(p.kind)o.kind=p.kind;if(p.hotPosition)o.hotPosition=p.hotPosition;if(p.viewCount!=null)o.viewCount=p.viewCount;if(p.bookmarkCount!=null)o.bookmarkCount=p.bookmarkCount;if(p.boost)o.boost=p.boost;if(p.repostCount!=null)o.repostCount=p.repostCount;if('myRepost' in p)o.myRepost=p.myRepost||null;if(p.source){o.source=p.source;o.sourceName=p.sourceName||p.originName||(p.origin&&p.origin.name)||'';o.sourceLabel=p.sourceLabel||(typeof extSrcLabel==='function'?extSrcLabel(Object.assign({},p,{sourceName:o.sourceName})):'来自 '+p.source);if(p.sourceUrl)o.sourceUrl=p.sourceUrl;o.ext=1;}
  /* 2.0.3 转帖：原帖整条带回来（已删除时只有 id + deleted），放进 postCache，点卡片能直接打开详情 */
  /* R2-9：只有服务器明确标 deleted 才是「真删」。原帖只带 id（没内嵌全文、没 author）时不判死刑，
     记成「未加载」（deleted:false），rpEmbed 会给可点的「查看原帖」占位，点后 GET /api/posts/:id 兜底。 */
  if(p.repostOf){const q=(p.repostOf&&typeof p.repostOf==='object')?p.repostOf:{id:p.repostOf};if(q.deleted)o.rp={id:String(q.id),deleted:true};else if(q.author){const oo=adoptPost(q);o.rp={id:String(oo.id),deleted:false};S.postCache=S.postCache||{};S.postCache[String(oo.id)]=oo}else if(q.id!=null)o.rp={id:String(q.id),deleted:false}}
  return o;
}
/* 帖子已被删除（作者删帖或管理员处理举报）：从内存列表和离线缓存里去掉，避免继续显示旧帖子 */
function dropPost(id,toast){
  if(!id)return false;let hit=false;
  if(Array.isArray(S.posts)){const n=S.posts.length;S.posts=S.posts.filter(p=>String(p.id)!==String(id));hit=S.posts.length!==n;if(hit&&typeof cacheWriteFeed==='function')cacheWriteFeed(S.posts)}
  if(toast&&typeof T==='function')T('该帖子已被删除');
  return hit;
}
function isGone(r){return r&&r.s===404}
let feedHiddenAt=0;
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){feedHiddenAt=Date.now();return}
  if(!feedHiddenAt||Date.now()-feedHiddenAt<15000)return;feedHiddenAt=0;
  const cur=S.st&&S.st[S.st.length-1];
  if(!cur&&S.tab==='home'&&typeof usingNet==='function'&&usingNet())refreshFeedSafe();
});
/* r8.3 不打断滚动的首页刷新（点首页标签 / 回到前台 / 切回首页时用）：
   - 拉取失败（断网、被拦）：什么都不显示，保留当前列表；
   - 用户在顶部：直接换上新列表；
   - 用户已经往下滑了：不动当前列表，新列表先放着，顶部出现「有 N 条新动态」，点了才换上并回到顶部；
     如果只是有帖子被删、没有新帖，回到顶部时再悄悄换上。 */
function homeSc(){const cur=S.st&&S.st[S.st.length-1];if(cur||S.tab!=='home')return null;return document.querySelector('#v .pg.home > .sc')}
async function refreshFeedSafe(){
  if(typeof usingNet!=='function'||!usingNet()||S.feedRefreshing)return;
  S.feedRefreshing=1;
  const prev=Array.isArray(S.posts)?S.posts:null,keep={posts:prev,cursor:S.postsCursor,hot:S.hotMode,err:S.postsErr},feed=S.feed;
  let ok=false;
  try{ok=await loadFeed()}catch(e){ok=false}finally{S.feedRefreshing=0}
  if(S.feed!==feed)return;
  /* 2.0.1 下拉刷新：等手指松开、iOS 顶部回弹结束再重绘，避免 r8.3 时的抖动 */
  if(typeof ptrSettle==='function')await ptrSettle();
  if(!ok){if(prev&&prev.length){S.posts=keep.posts;S.postsCursor=keep.cursor;S.hotMode=keep.hot;S.postsErr=keep.err||''}else if(typeof render==='function')render();return}
  const sc=homeSc();
  if(!sc||!prev||(sc.scrollTop||0)<=4){S.feedPending=null;if(sc&&typeof render==='function')render();return}
  const fresh={posts:S.posts,cursor:S.postsCursor,hot:S.hotMode};
  S.posts=keep.posts;S.postsCursor=keep.cursor;S.hotMode=keep.hot;S.postsErr=keep.err||'';
  const had=new Set(prev.map(p=>String(p.id)));
  const n=(fresh.posts||[]).filter(p=>!had.has(String(p.id))&&!(typeof isStory==='function'&&isStory(p))).length;
  S.feedPending={...fresh,n,feed};
  showNewPill();
}
function applyFeedPending(){const f=S.feedPending;if(!f)return false;S.feedPending=null;if(f.feed!==S.feed)return false;S.posts=f.posts;S.postsCursor=f.cursor;S.hotMode=f.hot;S.postsErr='';return true}
function newPill(){const f=S.feedPending;return f&&f.n>0&&f.feed===S.feed?`<button class="newpill" type="button" data-a="newposts">有 ${f.n>99?'99+':f.n} 条新动态</button>`:''}
/* 只插入/更新提示按钮，不重绘列表 */
function showNewPill(){const pg=document.querySelector('#v .pg.home');if(!pg)return;const old=pg.querySelector('.newpill');const html=newPill();
  if(!html){if(old)old.remove();return}
  if(old){old.outerHTML=html;return}
  const tt=pg.querySelector('.totop');const tmp=document.createElement('div');tmp.innerHTML=html;pg.insertBefore(tmp.firstElementChild,tt||null)}
/* 回到顶部且停下时，把放着的新列表换上（scroll 监听在 75_r7.js，每帧最多一次） */
function feedAtTop(sc){if(!S.feedPending||(sc.scrollTop||0)>4)return;setTimeout(()=>{const s=homeSc();if(!S.feedPending||!s||(s.scrollTop||0)>4)return;if(applyFeedPending()&&typeof render==='function')render()},200)}
function netPosts(){if(MODE!=='account'||!NET)return null;return S.posts}
async function loadFeed(){
  if(MODE!=='account'||!SESSION)return;
  /* r7 热门话题：先取管理员挑选的帖子（按管理员顺序）；一条都没挑或服务器还没有这个接口时，退回原来按话题标签的结果 */
  S.hotMode=0;S.feedPending=null;
  if(S.feed==='topic'){const h=await api('GET','/api/hot-posts?limit=20');if(h.s===200&&h.j&&Array.isArray(h.j.posts)&&h.j.posts.length){S.posts=h.j.posts.map(adoptPost);S.postsErr='';S.postsCursor=null;S.hotMode=1;return true}}
  const feedQ=S.feed==='follow'?'follow':S.feed==='topic'?'topic':S.feed==='time'?'time':'rec';
  const r=await api('GET','/api/posts?limit=50&feed='+feedQ);
  if(r.s!==200){
    if(S.feedRefreshing&&Array.isArray(S.posts)&&S.posts.length)return false;
    if(typeof cacheReadFeed==='function'){const cached=await cacheReadFeed();if(cached&&cached.length){S.posts=cached;S.postsErr='';return false}}
    S.postsErr=errMsg(r,'动态加载失败');return false}
  S.posts=dedupFeedPosts((r.j.posts||[]).map(adoptPost),true);S.postsErr='';S.postsCursor=r.j.nextCursor||null;
  if(Array.isArray(r.j.ads)){S.ads=r.j.ads;S.adEvery=r.j.adEvery||5;S.adLoad=(S.adLoad||0)+1}
  S.boosts=Array.isArray(r.j.boosts)?r.j.boosts.map(adoptPost):[];S.boostSlots=Array.isArray(r.j.boostSlots)?r.j.boostSlots:[2,7];
  if(typeof cacheWriteFeed==='function')cacheWriteFeed(S.posts);
  return true;
}
async function publishPost(text,meta){
  const body={text,clientId:'c'+Date.now()+'-'+Math.random().toString(36).slice(2,8)};
  if(meta){if(meta.audience)body.audience=meta.audience;if(meta.mood)body.mood=meta.mood;if(meta.location)body.location=meta.location;if(meta.tagged&&meta.tagged.length)body.tagged=meta.tagged.map(Number).filter(n=>n);if(meta.media&&meta.media.length)body.media=meta.media;if(meta.kind)body.kind=meta.kind;if(meta.poll)body.poll=meta.poll;if(meta.activity)body.activity=meta.activity;if(meta.repostOf)body.repostOf=meta.repostOf;}
  const r=await api('POST','/api/posts',body);
  if(r.s!==200){T(errMsg(r,'发布失败'));return null}
  const p=adoptPost(r.j.post);
  S.posts=S.posts||[];
  if(!S.posts.some(x=>x.id===p.id))S.posts.unshift(p);
  return p;
}
function usingNet(){return MODE==='account'&&!!NET}
/* r7：日常（story）不进帖子列表、不算帖子数；只在首页顶部一排显示（见 75_r7.js） */
function feedSrc(){const a=usingNet()?(Array.isArray(S.posts)?S.posts:[]):D.p;return typeof isStory==='function'?a.filter(p=>!isStory(p)):a}
function postsOf(id){return feedSrc().filter(p=>p.a==id)}

function adoptComment(c){
  rememberAuthor(c.author);
  const me=SESSION&&SESSION.user&&c.author&&Number(SESSION.user.id)===Number(c.author.id);
  const o={id:c.id,p:c.postId,pa:c.parentId||0,a:me?'me':String(c.author.id),at:c.createdAt,t:ago(c.createdAt),l:c.likeCount||0,ml:c.liked?1:0,x:c.deleted?'（已删除）':c.text,deleted:!!c.deleted,src:'net',depth:c.depth||0,rootId:c.rootId||c.id,replyTo:c.replyTo||null,replyCount:c.replyCount||0};if(c.source){o.source=c.source;o.sourceLabel=c.sourceLabel||'';o.ext=1;if(c.sourceUrl)o.sourceUrl=c.sourceUrl}return o;
}
async function loadComments(postId){
  if(!usingNet()||!SESSION)return;
  S.commentPost=postId;S.comments=S.comments&&S.commentPost===postId?S.comments:undefined;
  const r=await api('GET','/api/posts/'+postId+'/comments');
  if(isGone(r)){S.comments=[];S.commentErr='该帖子已被删除';dropPost(postId,true);return}
  if(r.s!==200){S.comments=[];S.commentErr=errMsg(r,'评论加载失败');return}
  S.comments=(r.j.comments||[]).map(adoptComment);S.commentErr='';S.commentPost=postId;
  const p=feedSrc().find(x=>x.id==postId);if(p)p.commentCount=r.j.commentCount;
}
function commentsOf(id){
  if(usingNet()&&S.commentPost==id&&Array.isArray(S.comments))return S.comments;
  return D.c.filter(c=>c.p==id);
}

async function loadFollows(){
  if(!usingNet()||!SESSION)return;
  const r=await api('GET','/api/follows?kind=following&user=me');
  if(r.s!==200)return;
  S.following=(r.j.users||[]).map(u=>String(u.id));
  S.followCounts={following:r.j.followingCount,followers:r.j.followerCount};
  (r.j.users||[]).forEach(rememberAuthor);
}
async function loadFollowList(kind,id){
  if(!usingNet()||!SESSION)return;
  const q=id&&id!='me'?'&user='+id:'';
  const r=await api('GET','/api/follows?kind='+(kind==='followers'?'followers':'following')+q);
  if(r.s!==200){S.followList=[];return}
  (r.j.users||[]).forEach(rememberAuthor);
  S.followList=(r.j.users||[]).map(u=>{rememberAuthor(u);return {id:String(u.id),followedByMe:!!u.followedByMe,n:u.displayName,h:u.username}});
  if(id==='me'||!id)S.followCounts={following:r.j.followingCount,followers:r.j.followerCount};
}
function followingIds(){return usingNet()&&Array.isArray(S.following)?S.following:null}
function isFollowed(id){if(id==='me')return false;const ids=followingIds();return ids?ids.includes(String(id)):fol('me',id)}

async function loadMoreFeed(){
  if(!usingNet()||!S.postsCursor||S.postsLoading)return;
  S.postsLoading=1;
  const feedQ=S.feed==='follow'?'follow':S.feed==='topic'?'topic':S.feed==='time'?'time':'rec';
  const r=await api('GET','/api/posts?limit=20&feed='+feedQ+'&cursor='+encodeURIComponent(S.postsCursor));
  S.postsLoading=0;
  if(r.s!==200){T(errMsg(r,'加载失败'));return}
  const more=dedupFeedPosts((r.j.posts||[]).map(adoptPost));
  const seen=new Set((S.posts||[]).map(p=>p.id));
  S.posts=(S.posts||[]).concat(more.filter(p=>!seen.has(p.id)));
  S.postsCursor=r.j.nextCursor||null;
}
/* 首页去重第二层（服务端已做第一层）：同一条原帖的多次转帖只留最新的一条。
   reset 时清空已见原帖记录（刷新首页）；翻页时接着记，跨页也不重复出现。 */
function dedupFeedPosts(list,reset){
  if(reset)S.seenRepostOf={};
  const seen=S.seenRepostOf=S.seenRepostOf||{};
  const out=[];
  for(const p of (list||[])){
    const key=p&&p.rp&&p.rp.id&&!p.rp.deleted?String(p.rp.id):null;
    if(key){if(seen[key])continue;seen[key]=1;}
    out.push(p);
  }
  return out;
}
function profileKey(id){return String(id==='me'&&SESSION&&SESSION.user?SESSION.user.id:id)}
/* 资料页帖子：直接问服务器要该作者的帖子（GET /api/posts?author=，带总数 total），
   不再只从已加载的首页缓存里筛。否则刚发的帖子还没进首页缓存时，资料页会显示 0 条。 */
async function loadProfilePosts(id,more){
  if(typeof usingNet!=='function'||!usingNet()||!SESSION)return false;
  const key=profileKey(id);
  S.profilePosts=S.profilePosts||{};
  const cur=S.profilePosts[key]||(S.profilePosts[key]={posts:[],cursor:null,total:null,loading:0,loaded:0,err:''});
  if(cur.loading)return false;
  if(cur.loaded&&!more)return false;
  if(more&&!cur.cursor)return false;
  cur.loading=1;
  const r=await api('GET','/api/posts?author='+encodeURIComponent(key)+'&limit=50'+(more&&cur.cursor?'&cursor='+encodeURIComponent(cur.cursor):''));
  cur.loading=0;
  if(r.s!==200){cur.err=errMsg(r,'帖子加载失败');if(typeof render==='function')render();return false}
  const list=(r.j.posts||[]).map(adoptPost);
  if(more){const seen=new Set(cur.posts.map(p=>p.id));cur.posts=cur.posts.concat(list.filter(p=>!seen.has(p.id)))}
  else cur.posts=list;
  cur.cursor=r.j.nextCursor||null;
  if(typeof r.j.total==='number')cur.total=r.j.total;
  cur.err='';cur.loaded=1;
  if(typeof render==='function')render();
  return true;
}
/* 资料页用的帖子列表：服务器取到后用服务器的（哪怕是 0 条）；还没取到时返回 null，调用方先用首页缓存顶着。 */
function profilePostsOf(id){
  const cur=S.profilePosts&&S.profilePosts[profileKey(id)];
  if(cur&&!cur.loading)return cur.posts;
  return null;
}
function profileTotalOf(id){
  const cur=S.profilePosts&&S.profilePosts[profileKey(id)];
  return cur&&typeof cur.total==='number'?cur.total:null;
}
/* 单条帖子兜底：详情页要的那条不在本机缓存里时，直接向服务器取一次（GET /api/posts/:id）。
   同时只发一次请求；取不到时记下来，详情页直接显示「帖子不存在」。 */
function loadOnePost(id){
  if(typeof usingNet!=='function'||!usingNet()||!SESSION)return Promise.resolve(null);
  S._onePostPend=S._onePostPend||{};
  if(S._onePostPend[id])return S._onePostPend[id];
  const p=api('GET','/api/posts/'+encodeURIComponent(id)).then(r=>{
    delete S._onePostPend[id];
    if(!r||r.s!==200||!r.j||!r.j.post){S._onePostMiss=S._onePostMiss||{};S._onePostMiss[id]=1;return null}
    const post=adoptPost(r.j.post);
    S.postCache=S.postCache||{};S.postCache[String(post.id)]=post;
    return post;
  });
  S._onePostPend[id]=p;
  return p;
}
