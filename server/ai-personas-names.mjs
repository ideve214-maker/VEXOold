// AI 内部账号取名 / 简介（第三轮修复 fix5）。
// 不联网、不调 AI：本地词库 + 查库查重，保证“一号一名、不重名”。
// 旧取名只有 NAME_A×NAME_B = 400 种组合，110 个账号几乎必然撞名；
// 旧简介固定以「官方内部账号」开头，直接暴露身份，所以新简介不再写身份。
import {ApiError} from './errors.mjs';
export const NAME_POOL_ZH = ['雾岛','云雀','半糖','星野','鹿原','青禾','晚樱','山月','白昼梦','清野','南风','知夏','眠眠','汽水','麦田','松果','木槿','栀子','听雨','观星','拾光','逐风','踏雪','望舒','怀瑾','清欢','长安','江南','漠河','桐花','竹影','梅坞','兰舟','灯火','渔歌','茶烟','书灯','荷塘','苇荡','枫林','松涛','竹海','兰溪','海棠','芍药','莲心','菱角','荸荠','茭白','荠菜','艾草','菖蒲','杜若','蘼芜','江蓠','幽兰','空谷','深涧','寒潭','清泉','云壑','烟霞','霓裳','羽扇','芒鞋','斗笠','蓑衣','扁舟','孤帆','远山','近水','楼台','亭榭','廊桥','水榭','花径','柳堤','芦花','荻港','梅岭','菊圃','桂苑','牡丹','芙蓉','藕花','茼蒿','马兰','茱萸','蕙草','荃蕙','芷兰','佩兰','霓旌','鹤氅','纶巾','阿月','阿星','阿野','阿澈','阿衡','阿砚','阿栀','阿棠','阿梨','阿杏','阿桃','阿禾','阿荞','北北','南南','小满','阿狸','桃子','柿子','栗子'];
export const NAME_POOL_EN = ['MossAndMilk','QuietComet','FernWilder','PaperLantern','LowTide','CedarJune','Wrenfield','JuniperVale','HazelThorn','RowanAsh','SageMarlow','WillaBrook','TheoMarsh','NoraFrost','EliotReed','MabelQuill','SilasWren','OpalSkye','JasperLane','CleoMarsh','FelixWilder','AdaLark','HugoFern','IrisVale','MiloQuill','NoraWren','OwenAsh','PearlJune','QuinnSage','RheaLark','SamWilder','TessMarlow','UmaFrost','VeraQuill','WadeReed','XenaVale','YaraThorn','ZekeAsh','AmberLane','BramMoss','CoraVale','DexQuill','ElleFrost','FinnWilder','GemmaSage','HankReed','IslaMarlow','JackThorn','KaraLark','LiamAsh','MiaVale','NoahQuill','OliveFrost','PennWilder','RosaMarsh','SethLane','TaraQuill','UgoReed','VadaSage','WillThorn','YvesAsh','ZaraLane','AmosMoss','BreeVale','ColeQuill','DanaFrost','EmmettReed','FreyaMarlow','GusThorn','HattieLark','IanAsh','JuneVale','KitQuill','LenaFrost','MaxWilder','NellMarsh','OtisLane','PippaQuill','ReedSage','SloaneThorn','TateVale','UnaAsh','VinceLane','WrenMoss','ZaneQuill'];
export const NAME_POOL_JA = ['YukiNoHana','SoraMame','Hoshizora','Tsukimi','ゆきの','そらまめ','つきみ','はなび','さくら','もみじ','あかり','ほたる','ゆうひ','あさひ','かぜ','もり','うみ','やま','かわ','はる','なつ','あき','ふゆ','そら','つき','ほし','ゆめ','こころ','あい','ひかり','ひな','りん','あおい','みさき','なお','けん','ゆうた','はると','れん','りく','たいよう','かい','しょう','だいち','りょう','かずき','たける','ゆうき','しん','あきら'];
export const NAME_POOL_KO = ['별빛','하늘','달빛','바다','산들','바람','구름','꽃잎','눈꽃','봄비','가을','겨울','여름','새벽','저녁','밤하늘','은하','혜성','유성','무지개','파도','모래','자갈','이슬','서리','안개','연기','불꽃','촛불','별똥'];
export const NAME_POOL = Object.freeze([...NAME_POOL_ZH, ...NAME_POOL_EN, ...NAME_POOL_JA, ...NAME_POOL_KO]);
export const NAME_A = ['雾岛','云雀','半糖','星野','鹿原','青禾','晚樱','山月','白昼','清野','南风','知夏','眠眠','汽水','麦田','松果','木槿','栀子','听雨','观星','拾光','逐风','踏雪','望舒','怀瑾','清欢','长安','江南','漠河','桐花','竹影','梅坞','兰舟','灯火','渔歌','茶烟','书灯','荷塘','苇荡','枫林'];
export const NAME_B = ['阿月','阿星','阿野','阿澈','阿衡','阿砚','阿栀','阿棠','阿梨','阿杏','阿桃','阿禾','阿荞','北北','南南','小满','阿狸','桃子','柿子','栗子','阿雾','阿云','阿雨','阿风','阿雪','阿霜','阿露','阿霞','阿霓','阿虹','阿海','阿山','阿川','阿江','阿湖','阿溪','阿泉','阿潭','阿泊'];
export const NAME_MAX_TRIES = 60;
const BIO_TEMPLATES = [
  interests => `关注${interests.join('、')}，看到有意思的会转`,
  interests => `平时看${interests.join('、')}，随便聊聊`,
  interests => `喜欢${interests.join('、')}`,
  interests => `${interests.join('、')}爱好者，潜水比较多`,
  interests => `爱看${interests.join('、')}，偶尔冒泡`,
];
export function personaBio(interests, random = Math.random) {
  const list = Array.isArray(interests) && interests.length ? interests : ['新鲜事'];
  return BIO_TEMPLATES[Math.floor(random() * BIO_TEMPLATES.length)](list).slice(0, 80);
}
const pick = (a, random) => a[Math.floor(random() * a.length)];
export function nameTaken(db, name) {
  return !!db.prepare('SELECT 1 FROM profiles WHERE display_name=? LIMIT 1').get(name);
}
export function uniqueDisplayName(db, {random = Math.random, pool = NAME_POOL} = {}) {
  for (let i = 0; i < NAME_MAX_TRIES; i++) {
    const n = pick(pool, random);
    if (!nameTaken(db, n)) return n;
  }
  for (let i = 0; i < NAME_MAX_TRIES; i++) {
    const n = (pick(NAME_A, random) + pick(NAME_B, random)).slice(0, 20);
    if (!nameTaken(db, n)) return n;
  }
  for (let n = 2; n < 100; n++) {
    const cand = (pick(pool, random) + n).slice(0, 20);
    if (!nameTaken(db, cand)) return cand;
  }
  throw new Error('生成显示名失败：名字库已用完');
}
export function assertDisplayNameAvailable(db, name, excludeUserId = null) {
  const row = excludeUserId == null
    ? db.prepare('SELECT user_id FROM profiles WHERE display_name=? LIMIT 1').get(name)
    : db.prepare('SELECT user_id FROM profiles WHERE display_name=? AND user_id<>? LIMIT 1').get(name, excludeUserId);
  if (row) throw new ApiError(400, 'DISPLAY_NAME_TAKEN', '这个名字已经被用了，换一个');
}
