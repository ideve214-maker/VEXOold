"""Build full patched source from the installed branch. Use preview then apply.
Every write checks preimage hashes. Never delete, reconstruct or open a user DB.
"""
from pathlib import Path
import re, os, sys, hashlib, json, difflib, subprocess, tempfile, shutil
root=Path(__file__).resolve().parents[2]
os.chdir(root)
work=root/'.dart_tool/vexo_stage5'
lib=Path('lib')
base=lib/'features/chat/data/stage5/integration'
manifest=work/'patch.json'
def require(ok,why):
 if not ok:raise SystemExit('STOP '+why)
def digest(b):return hashlib.sha256(b).hexdigest()
def read(p):return p.read_text(encoding='utf-8')
def single(items,why):
 items=list(items);require(len(items)==1,why+' matches='+str(len(items)));return items[0]
def locate(name):return single(lib.rglob(name),name)
def declaring(pattern):
 return single((x for x in lib.rglob('*.dart') if not x.name.endswith('.g.dart') and re.search(pattern,read(x))),pattern)
def once(rx,s,why):
 return single(re.finditer(rx,s,re.S),why)
def matching(text,i):
 stack=[]
 for m in re.finditer(r"""//[^\n]*|/\*.*?\*/|'{3}.*?'{3}|"{3}.*?"{3}|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|[(){}\[\]]""",text[i:],re.S):
  t=m.group()
  if len(t)!=1:continue
  if t in '([{':stack.append(t)
  else:
   require(stack and '([{'.index(stack.pop())==')]}'.index(t),'unbalanced source')
   if not stack:return i+m.start()
 raise SystemExit('STOP incomplete source')
def prepend(s,imports):
 m=re.search(r'(?m)^\s*(?:import|part |export )',s)
 require(m,'Dart import section')
 return s[:m.start()]+imports+'\n'+s[m.start():]
def imp(p,alias):return f"import 'package:vexo_native/{p.relative_to(lib).as_posix()}' as {alias};"
def add(changes,p,s):
 require(p not in changes,'duplicate '+str(p))
 changes[p]=s
def storage(changes):
 p=locate('vexo_drift_database.dart');s=read(p)
 require('MigrationStrategy get migration' not in s,'existing custom migration needs review')
 m=once(r'\bint\s+get\s+schemaVersion\s*=>\s*1\s*;',s,'schemaVersion v1')
 s=s[:m.start()]+'''int get schemaVersion => 2;
 @override
 MigrationStrategy get migration => wireDb.stage5Migration(this);'''+s[m.end():]
 add(changes,p,prepend(s,imp(base/'database.dart','wireDb')))
 p=locate('drift_app_database.dart');s=read(p)
 m=once(r'\bclass\s+DriftAppDatabase\s+[^{}]*?implements\s+[^{}]+?\{',s,'DriftAppDatabase implements')
 require('EncryptedHistoryStore' in m.group(),'EncryptedHistoryStore not implemented')
 # Derive the private queue invocation from clearAccount instead of guessing
 # the callback shape. Never call a private _db getter from another library.
 c=once(r'Future<void>\s+clearAccount\s*\(\s*(?:\{\s*)?(?:required\s+)?String\s+(\w+)[^)]*\)',s,'clearAccount(String)')
 a=c[1]; tail=s[c.end():]
 q=re.search(r'\b_run(?:<void>)?\(\s*'+re.escape(a)+r'\s*,\s*\((\w+)\)\s*(?:async\s*)?(?:=>\s*\1\.transaction\(\(\)\s*async\s*)?\{',tail)
 require(q and q.start()<180,'TODO need actual _run callback declaration and clearAccount transaction body')
 require('async' in q[0],'need asynchronous clearAccount operation')
 db=q[1]; start=c.end()+q.end()-1;end=matching(s,start)
 body=s[start+1:end]
 nested=re.search(r'\b'+db+r'\.transaction\(\(\)\s*async\s*\{',body)
 erase=f'await wireDb.eraseStage5Tables({db});'
 if nested:body=body[:nested.end()]+'\n'+erase+'\n'+body[nested.end():]
 elif '.transaction' in q.group():body=erase+'\n'+body
 else:body=f'await {db}.transaction(() async {{\n{erase}\n{body}\n}});'
 s=s[:start+1]+body+s[end:]
 s=s[:m.end()-1]+''', wireDb.Stage5DatabaseOwner {
 @override
 Future<T> withStage5Database<T>(String accountId, Future<T> Function(wireDrift.GeneratedDatabase db) action) {
    if(accountId.isEmpty)throw StateError('ACCOUNT_REQUIRED');
    return _run<T>(accountId,(db)async{
      final cipher=await db.customSelect('PRAGMA cipher_version').get();
      if(cipher.isEmpty||cipher.first.data.values.first.toString().isEmpty)throw StateError('SQLCIPHER_REQUIRED');
      return action(db);
    });
 }
 '''+s[m.end():]
 add(changes,p,prepend(s,imp(base/'database.dart','wireDb')+"\nimport 'package:drift/drift.dart' as wireDrift;"))
def adapter(changes):
 p=locate('events_client.dart');s=read(p);jim=read(locate('juggleim_adapter.dart'))
 con=once(r'\b(?:const\s+)?SseConnection\s*\(\s*\{([^{}]*)\}\s*\)\s*(?:;|:)',s,'SseConnection named constructor')
 fields=re.findall(r'this\.(\w+)',con[1])
 def pick(candidates):return single((n for n in fields if n in candidates),'SseConnection '+str(candidates))
 status=pick(['statusCode','status']);stream=pick(['bytes','stream','body','lines','chunks','data'])
 require('Stream<' in s,'SSE stream type')
 data='bytes'
 if re.search(r'Stream<String>\s+'+stream+r'\b',s):
  require(stream=='lines','TODO need SSE utf8 chunk vs line semantics')
  data='utf8.decoder.bind(bytes).transform(const LineSplitter())'
 args=[status+':status',stream+':'+data]
 for name in fields:
  if name in [status,stream]:continue
  if name in ('close','cancel','onClose','dispose','onCancel','abort'):args.append(name+':close')
  elif name=='headers' and 'Map<String, List<String>> headers' in s:args.append('headers:headers')
  elif re.search(r'required\s+this\.'+name+r'\b',con[1]):raise SystemExit('STOP unknown required SseConnection field '+name)
 states=once(r'enum\s+JimConnectionState\s*\{([^{}]+)\}',jim,'JimConnectionState')[1]
 def state(names):
  for name in names:
   if re.search(r'\b'+name+r'\b',states):return 'JimConnectionState.'+name
  raise SystemExit('STOP need JimConnectionState semantic mapping '+str(names))
 dc=state(['disconnected','idle','offline']);ing=state(['connecting']);on=state(['connected','online']);err=state(['failed','error','disconnected','offline','idle'])
 sent=once(r'\b(DateTime|int|Object|String|num|dynamic)(\??)\s+(?:\w+\s*,\s*)*sentTime\s*[,;]',jim,'JimRawMessage.sentTime type')
 stamp={'int':'_millis(e.sentTime)','num':'_millis(e.sentTime)','DateTime':'_date(e.sentTime)','Object':'e.sentTime','dynamic':'e.sentTime','String':'e.sentTime?.toString()'}[sent[1]]
 helpers=''
 if sent[1] in ('int','num','DateTime'):
  helpers="""int? _millis(Object? v){
   if(v is int)return v;
   if(v is DateTime)return v.millisecondsSinceEpoch;
   if(v is String)return int.tryParse(v)??DateTime.tryParse(v)?.millisecondsSinceEpoch;
   return null;
 }
 """
 if sent[1]=='DateTime':helpers+='DateTime? _date(Object? v){final n=_millis(v);return n==null?null:DateTime.fromMillisecondsSinceEpoch(n,isUtc:true);}'
 if re.search(r'\bString\??\s+Function\(\)\??\s+bearerOf',s):
  token='account.syncBearer'
 else:
  token='account.bearer'
  require(re.search(r'Future(?:Or)?<String\??>\s+Function\(\)\??\s+bearerOf|(?:BearerOf|BearerReader|BearerProvider)\??\s+bearerOf',s),'TODO confirm EventsClient.bearerOf asynchronous token reader signature')
 imports="import 'dart:convert';" if data!='bytes' else ''
 result=f"""{imports}
 import '../../events_client.dart';
 import '../../juggleim_adapter.dart';
 import 'providers.dart';
 import 'events_mapping.dart';
 {helpers}
 final hostEvents=EventFactories(
   (status,bytes,close,headers)=>SseConnection({','.join(args)}),
   (transport,account)=>EventsClient(transport:transport,bearerOf:{token}),
   (classify)=>eventCodec(classify:classify,disconnected:{dc},connecting:{ing},connected:{on},failed:{err},
    raw:(e)=>JimRawMessage(messageId:e.messageId??(e.jimMsgId==null?throw StateError('MESSAGE_ID_REQUIRED'):'jim:${{e.jimMsgId}}'),
     conversationId:e.conversationId,senderId:e.senderId,senderName:e.senderName,content:e.content,sentTime:{stamp})));
 """
 add(changes,base/'host_events.dart',result)
def root_and_chat(changes):
 p=locate('persistence_providers.dart')
 e=declaring(r'\bfinal\s+e2eeEngineProvider\s*=')
 hist=declaring(r'\bfinal\s+encryptedHistoryStoreProvider\s*=')
 acc=declaring(r'\bfinal\s+currentAccountIdProvider\s*=')
 imports='\n'.join([imp(e,'wireCrypto'),imp(hist,'wireHistory'),imp(acc,'wireFeed'),
  imp(base/'database.dart','wireDb'),imp(base/'providers.dart','wire'),imp(base/'host_events.dart','wireEvents'),
  "import 'package:flutter_riverpod/flutter_riverpod.dart' as wirePod;"])
 # Keep the actual disabled implementation constructor, without guessing const.
 fallback=once(r'\b(?:const\s+)?UnavailableE2eeEngine\(\s*\)',re.split(r'\bfinal\s+e2eeEngineProvider\s*=',read(e),1)[1].split(';',1)[0],'disabled engine factory')
 unavailable=declaring(r'class\s+UnavailableE2eeEngine\b')
 imports+='\n'+imp(unavailable,'wireUnavailable')
 init=('const ' if 'const' in fallback.group() else '')+'wireUnavailable.UnavailableE2eeEngine()'
 add(changes,p,prepend(read(p),imports)+"""
 List<wirePod.Override> stage5ProductionOverrides({wire.Stage5Services services=const wire.Stage5Services()})=>[
 ...productionPersistenceOverrides(),
 wire.stage5ServicesProvider.overrideWithValue(services),
 wire.stage5AccountIdProvider.overrideWith((ref){
   final Object? id=ref.watch(wireFeed.currentAccountIdProvider);
   return id is String && id.isNotEmpty?id:null;
 }),
 wire.stage5OwnerProvider.overrideWith((ref){
   final Object? db=ref.watch(wireHistory.encryptedHistoryStoreProvider);
   return db is wireDb.Stage5DatabaseOwner?db:null;
 }),
 wire.stage5EventFactoriesProvider.overrideWithValue(wireEvents.hostEvents),
 wireCrypto.e2eeEngineProvider.overrideWith((ref){
   final account=ref.watch(wire.stage5AccountProvider);
   if(account==null||!account.config.flags.olm)return """+init+""";
   return account.engine;
 }),
 ];
 """)
 p=lib/'main.dart';s=read(p)
 m=once(r'\bproductionPersistenceOverrides\(\s*\)',s,'production scope')
 s=s[:m.start()]+'stage5ProductionOverrides()'+s[m.end():]
 # Keep app tree, only add an invisible push lifecycle listener.
 m=once(r'\bProviderScope\(\s*overrides:\s*stage5ProductionOverrides\(\)\s*,\s*child\s*:',s,'ProviderScope child')
 end=matching(s,s.index('(',m.start()))
 child=s[m.end():end].strip().rstrip(',').strip()
 require(child and 'overrides:' not in child,'unexpected ProviderScope')
 s=s[:m.end()]+'wireBoot.Stage5Boot(child:'+child+')'+s[end:]
 add(changes,p,prepend(s,imp(base/'boot.dart','wireBoot')))
 p=declaring(r'\bfinal\s+chatControllerProvider\s*=')
 s=read(p)
 cp=read(locate('chat_controller.dart'))
 require(re.search(r'attachEvents\(\s*Stream<ServerEvent>',cp),'TODO need actual attachEvents signature; do not pass unfiltered events')
 require(re.search(r'startJim\(\s*\)',cp),'TODO need actual startJim signature')
 tail=once(r'\bfinal\s+chatControllerProvider\s*=',s,'chat provider').start()
 m=once(r'(?:final\s+(?:ChatController\s+)?(\w+)\s*=|return)\s*ChatController\s*\(',s[tail:],'controller factory')
 start=tail+m.start();left=tail+m.end()-1;right=matching(s,left)
 require('jimAdapter:' not in s[left:right] and 'e2ee:' in s[left:right],'controller already patched or missing e2ee')
 require(s[right+1:].lstrip().startswith(';'),'unexpected cascaded controller construction')
 var=m[1] or 'wiredController'
 prefix=s[start:left+1] if m[1] else 'final wiredController=ChatController('
 ctor=s[left+1:right].strip().rstrip(',')
 patched="""final receiver=ref.watch(wire.stage5ReceiverProvider);
 """+prefix+ctor+',jimAdapter:receiver?.adapter);'+"""
 if(receiver!=null){
    wire.attachReceiver(receiver, """+var+""".attachEvents, """+var+""".startJim);
    ref.onDispose(()=>wire.stopController("""+var+""".stopJim));
 }
 """+('return wiredController;' if not m[1] else '')
 s=s[:start]+patched+s[s.index(';',right)+1:]
 add(changes,p,prepend(s,imp(base/'providers.dart','wire')))
def filtered_registrant():
 path=Path('ios/Runner/GeneratedPluginRegistrant.m')
 require(path.is_file(),'Flutter-generated iOS registrant required. Run flutter pub get first.')
 s=read(path)
 require('@implementation GeneratedPluginRegistrant' in s,'unexpected generated iOS source')
 rx=r'(?m)^\s*\[FLTFirebaseMessagingPlugin\s+registerWithRegistrar:\s*\[registry\s+registrarForPlugin:@"FLTFirebaseMessagingPlugin"\]\];[ \t]*$'
 if 'FLTFirebaseMessagingPlugin' in s:
  m=once(rx,s,'review firebase_messaging registration call')
  s=s[:m.start()]+'\n  // No automatic APNs registration in this build.'+s[m.end():]
 require('FLTFirebaseMessagingPlugin' not in s.split('@implementation GeneratedPluginRegistrant',1)[1],'unexpected iOS plugin call')
 return '// Derived locally from the current Flutter registrant. Push disabled.\n'+s
def sync_ios():
 m=json.loads(read(manifest))
 require(m['status']=='applied','apply first')
 dst=Path('ios/Runner/Stage5PluginRegistrant.m')
 pair=m['files'][dst.as_posix()]
 require(pair[0] is None and not dst.is_symlink() and digest(dst.read_bytes())==pair[1],'registrant has local changes')
 updated=filtered_registrant().encode()
 if digest(updated)!=pair[1]:
  old=dst.read_bytes()
  try:
   write_atomic(dst,updated)
   write_atomic(work/'after'/dst,updated)
   pair[1]=digest(updated)
   write_atomic(manifest,json.dumps(m,indent=2).encode())
  except BaseException:
   write_atomic(dst,old)
   write_atomic(work/'after'/dst,old)
   raise
 check_ios()
def check_ios():
 dst=Path('ios/Runner/Stage5PluginRegistrant.m')
 require(dst.is_file() and read(dst)==filtered_registrant(),'stale iOS filtered plugin list, restore and regenerate')
 require('path = Stage5PluginRegistrant.m;' in read(Path('ios/Runner.xcodeproj/project.pbxproj')),'Runner target not filtered')
 print('iOS registrant checked, no automatic Firebase Messaging registration')
def native(changes):
 import xml.etree.ElementTree as et, plistlib
 p=Path('android/app/src/main/AndroidManifest.xml');s=read(p)
 app=once(r'<application\b[^>]*>',s,'Android application')
 for name in ('firebase_messaging_auto_init_enabled','firebase_analytics_collection_enabled'):
  if name in s:
   require(re.search(r'<meta-data[^>]*android:name="'+name+r'"[^>]*android:value="false"',s),'review existing Firebase setting '+name)
  else:
   s=s[:app.end()]+'\n        <meta-data android:name="'+name+'" android:value="false" />'+s[app.end():]
 et.fromstring(s)
 if s!=read(p):add(changes,p,s)
 p=Path('ios/Runner/Info.plist');s=read(p);info=plistlib.loads(s.encode())
 key='FirebaseMessagingAutoInitEnabled'
 if key in info:require(info[key] is False,'review existing FCM automatic initialization')
 else:
  s=s.replace('<dict>','<dict>\n\t<key>'+key+'</key>\n\t<false/>',1)
  require(plistlib.loads(s.encode())[key] is False,'plist configuration')
  add(changes,p,s)
 # The pinned plugin registers for APNs during application launch even before
 # FirebaseMessaging.getToken(). Compile a filtered *copy*, leaving Flutter's
 # generated registrant and the signed application delegate untouched.
 proj=Path('ios/Runner.xcodeproj/project.pbxproj')
 pbx=read(proj)
 target=once(r'path = GeneratedPluginRegistrant\.m;',pbx,'Runner registrant file reference')
 pbx=pbx[:target.start()]+'path = Stage5PluginRegistrant.m;'+pbx[target.end():]
 dst=Path('ios/Runner/Stage5PluginRegistrant.m')
 require(not dst.exists(),'unexpected existing Stage5PluginRegistrant.m')
 if Path('ios/Runner/GeneratedPluginRegistrant.m').is_file():
  add(changes,dst,filtered_registrant())
 else:
  print('iOS build blocked until Flutter generates the registrant and sync-ios runs.')
  add(changes,dst,'#error "Run flutter pub get and python tool/stage5/integrate.py sync-ios before building iOS"\n')
 if '--ios15' in sys.argv:
  p=proj;s=pbx
  rx=r'(IPHONEOS_DEPLOYMENT_TARGET\s*=\s*)([0-9.]+)(\s*;)'
  targets=re.findall(rx,s)
  require(targets and all(t[1] in ['13.0','15.0'] for t in targets),'review iOS target versions')
  new=re.sub(rx,lambda m:m[1]+'15.0'+m[3],s)
  pbx=new
  p=Path('ios/Podfile')
  if p.exists():
   s=read(p)
   m=once(r"""(?m)^[ \t]*#?[ \t]*platform[ \t]+:ios,[ \t]*['"](?:13\.0|15\.0)['"][ \t]*$""",s,'Podfile iOS 13/15 directive')
   new=s[:m.start()]+"platform :ios, '15.0'"+s[m.end():]
   if s!=new:add(changes,p,new)
  else:add(changes,p,read(Path('tool/stage5/Podfile.ios15')))
  p=Path('ios/Flutter/AppFrameworkInfo.plist')
  if p.is_file():
   s=read(p)
   s2=re.sub(r'(<key>MinimumOSVersion</key>\s*<string>)(?:1[0-4]\.0)(</string>)',lambda m:m[1]+'15.0'+m[2],s)
   if s!=s2:add(changes,p,s2)
 else:print('iOS minimum unchanged. Pinned Firebase podspecs require 15.0.')
 add(changes,proj,pbx)
 p=Path('android/app/build.gradle.kts');s=read(p)
 require('app.nova.client' in s and 'android {' in s,'Android package mismatch')
 if 'isCoreLibraryDesugaringEnabled' in s:
  require(re.search(r'isCoreLibraryDesugaringEnabled\s*=\s*true',s),'desugaring is disabled')
 else:
  require(s.count('compileOptions {')==1,'Android compileOptions')
  s=s.replace('compileOptions {','compileOptions {\n        isCoreLibraryDesugaringEnabled = true')
 if 'desugar_jdk_libs' not in s:
  s+='\ndependencies { coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4") }\n'
 # jniLibs is the standard AGP source set. Make native release validation opt-in.
 s+="""
 // VEXO stage5. AGP already packages src/main/jniLibs/<abi>/libvexo_olm_bridge.so.
 if (providers.gradleProperty("verifyVexoOlm").orNull == "true") {
     listOf("arm64-v8a","armeabi-v7a","x86_64").forEach { abi ->
         check(file("src/main/jniLibs/$abi/libvexo_olm_bridge.so").isFile) { "Missing Olm library for $abi" }
     }
 }
 """
 add(changes,p,s)
 for n in ['Debug','Release','Profile']:
  p=Path('ios/Flutter/'+n+'.xcconfig')
  if p.exists():add(changes,p,read(p)+'\n#include? "../stage5/Enabled.xcconfig"\n')
 p=Path('windows/CMakeLists.txt');s=read(p)
 require('INSTALL_BUNDLE_LIB_DIR' in s,'Windows bundle directory missing')
 add(changes,p,s+"""
 # Optional until a verified native build is supplied. Never load from cwd.
 if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/stage5/native/vexo_olm_bridge.dll")
   include(stage5/install_olm.cmake)
 endif()
 """)
def preview():
 require('name: vexo_native' in read(Path('pubspec.yaml')),'run from vexo_native')
 changes={}
 for f in (storage,adapter,root_and_chat,native):
  f(changes)
 require(not manifest.exists() or json.loads(read(manifest))['status']!='applied','already applied')
 work.mkdir(parents=True,exist_ok=True)
 for old in ('after','before'):
  d=work/old
  if d.exists():
   require(not d.is_symlink() and d.resolve().parent==work.resolve(),'bad staging directory')
   shutil.rmtree(d)
 files={};diff=[]
 for p,s in changes.items():
  require(not p.is_symlink() and root in p.resolve().parents,'target outside project')
  if p.name=='host_events.dart':require(not p.exists(),'host events already exist')
  before=p.read_bytes() if p.exists() else None
  dest=work/'after'/p;dest.parent.mkdir(parents=True,exist_ok=True)
  dest.write_bytes(s.encode())
  if p.suffix=='.dart':
   dart=shutil.which('dart')
   require(dart,'dart SDK required')
   subprocess.run([dart,'format',str(dest)],check=True)
  if before is not None:
   backup=work/'before'/p;backup.parent.mkdir(parents=True,exist_ok=True);backup.write_bytes(before)
  files[p.as_posix()]=[None if before is None else digest(before),digest(dest.read_bytes())]
  diff.extend(difflib.unified_diff((before or b'').decode().splitlines(True),read(dest).splitlines(True),fromfile='a/'+str(p),tofile='b/'+str(p)))
 (work/'integration.diff').write_text(''.join(diff),encoding='utf8')
 manifest.write_text(json.dumps(dict(status='preview',files=files),indent=2))
 print('Preview only. Complete output:',work/'after')
def write_atomic(p,data):
 if data is None:p.unlink();return
 with tempfile.NamedTemporaryFile(dir=p.parent,delete=False) as t:t.write(data)
 if p.exists():shutil.copymode(p,t.name)
 os.replace(t.name,p)
def apply(restore):
 m=json.loads(read(manifest));require(m['status']==('applied' if restore else 'preview'),'wrong patch state')
 batch=[]
 for name,hashes in m['files'].items():
  p=Path(name)
  require(not p.is_symlink() and root in p.resolve().parents and p.parts[0] in ('lib','ios','android','windows'),'bad target')
  src=p.read_bytes() if p.exists() else None
  old,new=hashes[::-1] if restore else hashes
  require((digest(src) if src is not None else None)==old,'local edits: '+name)
  data=(work/('before' if restore else 'after')/p).read_bytes() if new is not None else None
  require(data is None or digest(data)==new,'candidate changed: '+name)
  batch.append((p,src,data))
 done=[]
 try:
  for p,src,data in batch:write_atomic(p,data);done.append((p,src))
  m['status']='restored' if restore else 'applied';write_atomic(manifest,json.dumps(m,indent=2).encode())
 except BaseException:
  for p,src in reversed(done):write_atomic(p,src)
  raise
 print(m['status'],len(batch),'files')
if __name__=='__main__':
 require(len(sys.argv)<=2 or sys.argv[1:]==['preview','--ios15'],'expected preview [--ios15] | apply | restore')
 mode=sys.argv[1] if len(sys.argv)>1 else 'preview'
 if mode=='sync-ios':sync_ios()
 elif mode=='check-ios':check_ios()
 elif mode=='preview':preview()
 elif mode in ('apply','restore'):apply(mode=='restore')
 else:raise SystemExit('preview [--ios15] | apply | restore | sync-ios | check-ios')
