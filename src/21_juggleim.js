/* JuggleIM 收消息：SDK 只负责收（代替 SSE），发送仍走 NOVA 的 POST。
   未配置时 /api/im/token 返回 503，jimStart 直接返回，聊天走老路。
   E2EE 密文只做原串透传：SDK 收到的 content 是密文时，原样交给
   e2eeDecrypt，不解析、不改写。26_e2ee.js 不动。 */
function jimParse(s){try{return JSON.parse(s)}catch(e){return null}}
function jimIsCiphertext(s){
  if(typeof s!=='string'||!s)return false;
  const o=jimParse(s);
  return !!(o&&o.v===1&&Array.isArray(o.envelopes)&&o.envelopes.length);
}
function jimConversations(){
  try{
    const list=typeof cvSrc==='function'?cvSrc():[];
    return Array.isArray(list)?list:[];
  }catch(e){return []}
}
// SDK 消息 → NOVA 会话：群聊的 conversationId 就是 NOVA 会话 id；
// 单聊的 conversationId 是对方用户 id（或直接拿 sender.id 找）。
function jimConvOf(msg){
  if(!msg)return null;
  const list=jimConversations();
  const cid=msg.conversationId!=null?String(msg.conversationId):'';
  if(cid){
    const byId=list.find(c=>String(c.id)===cid);
    if(byId)return byId;
    const byPeer=list.find(c=>!c.g&&c.peerId!=null&&String(c.peerId)===cid);
    if(byPeer)return byPeer;
  }
  const sid=msg.sender&&(msg.sender.id!=null?msg.sender.id:(msg.senderId||msg.sender_id));
  if(sid!=null){
    const bySender=list.find(c=>!c.g&&c.peerId!=null&&String(c.peerId)===String(sid));
    if(bySender)return bySender;
  }
  return null;
}
// SDK 的 Message → pubMsg 的形状（adoptMsg 能直接用）。
function jimToPubMsg(msg,conv){
  if(!msg||!conv)return null;
  const jimMsgId=msg.messageId||msg.msgId||msg.msg_id;
  if(!jimMsgId)return null;
  let content='',extra=null;
  const raw=msg.content;
  if(raw&&typeof raw==='object'){
    content=typeof raw.content==='string'?raw.content:'';
    if(typeof raw.extra==='string'&&raw.extra)extra=jimParse(raw.extra);
    else if(raw.extra&&typeof raw.extra==='object')extra=raw.extra;
  }else if(typeof raw==='string'){
    const o=jimParse(raw);
    if(o&&typeof o.content==='string'){content=o.content;if(typeof o.extra==='string'&&o.extra)extra=jimParse(o.extra);else if(o.extra&&typeof o.extra==='object')extra=o.extra}
    else content=raw;
  }
  const sid=msg.sender&&(msg.sender.id!=null?msg.sender.id:(msg.senderId||msg.sender_id));
  const me=SESSION&&SESSION.user&&sid!=null&&Number(SESSION.user.id)===Number(sid);
  const enc=jimIsCiphertext(content);
  const out={
    id:'jim:'+String(jimMsgId),
    jimMsgId:String(jimMsgId),
    conversationId:conv.id,
    author:{id:sid!=null?Number(sid):0,displayName:(msg.sender&&msg.sender.name)||'',username:(msg.sender&&msg.sender.name)||''},
    kind:'text',
    text:enc?'':content,
    encrypted:enc,
    ciphertext:enc?content:undefined,
    e2eeType:enc?'olm':undefined,
    deleted:false,
    createdAt:msg.sentTime||msg.sent_time||Date.now(),
    mine:!!me,
    clientId:(extra&&extra.clientId)||undefined,
    atAll:!!(extra&&extra.atAll),
    mediaId:(extra&&extra.mediaId)||undefined,
    sticker:(extra&&extra.sticker)||undefined,
    status:'已发送',
    readBy:[],
    replyTo:null,
    forwarded:false,
    reactions:[],
  };
  // 媒体：服务端没把 media 对象带过来，先用 {id, kind:'file'} 占位，
  // 打开会话翻历史时服务端会返回完整 media。
  if(extra&&extra.mediaId)out.media={id:extra.mediaId,kind:'file'};
  // 引用：从本地已加载的消息里找原文，找不到只留 id。
  if(extra&&extra.replyToId){
    const arr=(S.messages&&S.messages[conv.id])||[];
    const orig=arr.find(x=>x[5]==extra.replyToId);
    if(orig)out.replyTo={id:extra.replyToId,author:{id:0,displayName:'',username:''},text:String(orig[4]||''),encrypted:false,deleted:false,state:'ok'};
    else out.replyTo={id:extra.replyToId,author:null,text:'',encrypted:false,deleted:false,state:'ok'};
  }
  return out;
}
function jimOnMessage(msg){
  try{
    const conv=jimConvOf(msg);
    if(!conv||!conv.jim||!conv.jim.enabled)return;
    const pub=jimToPubMsg(msg,conv);
    if(!pub)return;
    if(typeof applyEvent==='function')applyEvent('conversation.message',{conversationId:conv.id,message:pub,fromJim:true});
  }catch(e){}
}
function jimOnRecall(data){
  try{
    const m=(data&&(data.message||data))||null;
    if(!m)return;
    const conv=jimConvOf(m);
    if(!conv||!conv.jim||!conv.jim.enabled)return;
    const jimMsgId=m.messageId||m.msgId||m.msg_id;
    if(!jimMsgId)return;
    // 撤回按 jimMsgId 匹配（行里的 nova id 和 SDK 的 jim id 不一样）。
    if(typeof applyEvent==='function')applyEvent('conversation.recall',{conversationId:conv.id,message:{id:'jim:'+String(jimMsgId),jimMsgId:String(jimMsgId),conversationId:conv.id}});
  }catch(e){}
}
function jimOnState(s){
  try{S.jimState=s&&s.state!=null?s.state:(s||null)}catch(e){}
}
async function jimStart(){
  if(typeof usingNet!=='function'||!usingNet()||!SESSION)return;
  if(S.jimOn)return;
  if(typeof JuggleIM==='undefined'||!JuggleIM||typeof JuggleIM.init!=='function')return;
  const r=await api('GET','/api/im/token');
  if(r.s!==200||!r.j||!r.j.token)return;
  try{
    const provider=JuggleIM.init({appkey:r.j.appKey,serverList:[r.j.wsUrl]});
    const E=JuggleIM.Event||{};
    if(typeof provider.on==='function'){
      if(E.MESSAGE_RECEIVED)provider.on(E.MESSAGE_RECEIVED,jimOnMessage);
      if(E.MESSAGE_RECALLED)provider.on(E.MESSAGE_RECALLED,jimOnRecall);
      if(E.STATE_CHANGED)provider.on(E.STATE_CHANGED,jimOnState);
    }else if(typeof provider.addEventListener==='function'){
      if(E.MESSAGE_RECEIVED)provider.addEventListener(E.MESSAGE_RECEIVED,jimOnMessage);
      if(E.MESSAGE_RECALLED)provider.addEventListener(E.MESSAGE_RECALLED,jimOnRecall);
    }
    await provider.connect({id:String(r.j.userId),token:r.j.token});
    S.jim={provider};
    S.jimOn=1;
  }catch(e){
    S.jimOn=0;
    S.jim=null;
  }
}
async function jimStop(){
  const p=S.jim&&S.jim.provider;
  S.jimOn=0;
  S.jim=null;
  if(p&&typeof p.disconnect==='function'){try{await p.disconnect()}catch(e){}}
}
