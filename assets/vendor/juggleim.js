(() => {
  // node_modules/jugglechat-websdk/index.js
  var noop = () => {
  };
  var isObject = (e) => "[object Object]" === Object.prototype.toString.call(e);
  var isArray = (e) => "[object Array]" === Object.prototype.toString.call(e);
  var isFunction = (e) => "[object Function]" === Object.prototype.toString.call(e);
  var isAsyncFunction = (e) => "[object AsyncFunction]" === Object.prototype.toString.call(e);
  var isString = (e) => "[object String]" === Object.prototype.toString.call(e);
  var isBoolean = (e) => "[object Boolean]" === Object.prototype.toString.call(e);
  var isFile = (e) => "[object File]" === Object.prototype.toString.call(e);
  var isUndefined = (e) => "[object Undefined]" === Object.prototype.toString.call(e);
  var isNull = (e) => "[object Null]" === Object.prototype.toString.call(e);
  var isNumber = (e) => "[object Number]" === Object.prototype.toString.call(e);
  var _isNaN = (e) => isNaN(+e);
  var stringify = (e) => JSON.stringify(e);
  var parse = (t) => {
    let n = {};
    try {
      n = JSON.parse(t);
    } catch (s) {
      n = t;
    }
    return n;
  };
  var forEach = (e, t) => {
    t = t || noop;
    isObject(e) && (() => {
      for (var n in e) t(e[n], n, e);
    })(), isArray(e) && (() => {
      for (var n = 0, s = e.length; n < s; n++) t(e[n], n, e);
    })();
  };
  var isEmpty = (e) => {
    let t = true;
    return isObject(e) && forEach(e, () => {
      t = false;
    }), (isString(e) || isArray(e)) && (t = 0 === e.length), isNumber(e) && (t = -1 === e), t;
  };
  var rename = (e, t) => {
    var n = isObject(e);
    n && (e = [e]), e = parse(stringify(e));
    var s = function(e2, n2, s2) {
      delete s2[n2], n2 = t[n2], s2[n2] = e2;
    };
    return forEach(e, (e2) => {
      forEach(e2, (e3, n2, o) => {
        var i = n2 in t;
        (i ? s : noop)(e3, n2, o);
      });
    }), isObject ? e[0] : e;
  };
  var extend = (e, t) => (t = isArray(t) ? t : [t], forEach(t, (t2) => {
    for (let n in t2) {
      let s = t2[n];
      isUndefined(s) || (e[n] = s);
    }
  }), e);
  var Defer = Promise;
  var deferred = (e) => new Defer(e);
  var templateFormat = (e, t, n) => {
    isArray(t) || (t = [t]);
    let s = [], o = (t2) => e.replace(n || /\\?\{([^}]+)\}/g, (e2, n2) => "\\" === e2.charAt(0) ? e2.slice(1) : void 0 === t2[n2] ? "{" + n2 + "}" : t2[n2]);
    for (let r = 0, i = t.length; r < i; r++) s.push(o(t[r]));
    return s.join("");
  };
  var isContain = (e, t) => -1 < e.indexOf(t);
  var isEqual = (e, t) => e === t;
  var Cache$1 = (e) => {
    isObject(e) || (e = {});
    let t = (t2, n2) => {
      e[t2] = n2;
    }, n = (t2) => e[t2], s = (t2) => {
      delete e[t2];
    }, o = () => {
      let t2 = [];
      for (let n2 in e) t2.push(n2);
      return t2;
    }, i = () => {
      e = {};
    };
    return { set: t, get: n, remove: s, getKeys: o, clear: i };
  };
  var map = (e, t) => e.map(t);
  var filter = (e, t) => e.filter(t);
  var uniq = (e, t) => {
    let n = [], s = {};
    return e.forEach((e2) => {
      let n2 = t(e2);
      s[n2.key] = n2.value;
    }), forEach(s, (e2) => {
      n.push(e2);
    }), n;
  };
  var some = (e, t) => e.some(t);
  var toJSON = (e) => JSON.stringify(e);
  var toArray = (e) => {
    let t = [];
    return forEach(e, (e2, n) => {
      t.push([n, e2]);
    }), t;
  };
  var isInclude = (e, t) => -1 < e.indexOf(t);
  var clone$1 = (e) => JSON.parse(JSON.stringify(e));
  function Index() {
    let e = 0;
    this.add = () => {
      e += 1;
    }, this.get = () => e, this.reset = () => {
      e = 0;
    };
  }
  function Observer() {
    let e = [];
    this.add = (t, n) => {
      if (isFunction(t)) {
        if (n) return e = [t];
        e.push(t);
      }
    }, this.remove = (t) => {
      e = filter(e, (e2) => e2 !== t);
    }, this.emit = (t) => {
      forEach(e, (e2) => {
        e2(t);
      });
    };
  }
  function Prosumer() {
    let e = [], t = false;
    this.produce = (t2) => {
      e.push(t2);
    }, this.consume = (n, s) => {
      if (t) return;
      t = true;
      let o = () => {
        let i = e.shift();
        return isUndefined(i) ? (t = false, void (s && s())) : void n(i, o);
      };
      o();
    }, this.isExeuting = function() {
      return t;
    };
  }
  var getBrowser = () => {
    let e = navigator.userAgent, t = "", n = "";
    return /(Msie|Firefox|Opera|Chrome|Netscape)\D+(\d[\d.]*)/.test(e) && (t = RegExp.$1, n = RegExp.$2), /Version\D+(\d[\d.]*).*Safari/.test(e) && (t = "Safari", n = RegExp.$1), { name: t, version: n };
  };
  var getUUID = () => "j" + "xxxx-xxxx-xxxx".replace(/[xy]/g, function(e) {
    let t = 0 | 16 * Math.random(), n = "x" == e ? t : 8 | 3 & t;
    return n.toString(16);
  });
  var getProtocol = (e = "") => {
    "undefined" == typeof location && (location = { protocol: "https:" });
    let t = location.protocol;
    isEqual(t, "file:") && (t = "http:"), (isInclude(e, "https://") || isInclude(e, "wss://")) && (t = "https:");
    let n = { "http:": "ws:", "https:": "wss:" }, s = n[t];
    return { http: t, ws: s };
  };
  var sort = (e, t) => {
    const n = e.length;
    if (2 > n) return e;
    for (let s = 0; s < n - 1; s++) for (let o = s + 1; o < n; o++) t(e[o], e[s]) && ([e[s], e[o]] = [e[o], e[s]]);
    return e;
  };
  var quickSort = (e, t) => {
    if (2 > e.length) return e;
    let n = e[0], s = [], o = [];
    for (let r = 1; r < e.length; r++) t(e[r], n) ? s.push(e[r]) : o.push(e[r]);
    return [...quickSort(s, t), n, ...quickSort(o, t)];
  };
  var find = (e, t) => {
    let n = e.length, s = -1;
    for (let o = 0, i; o < n; o++) if (i = e[o], t(i)) {
      s = o;
      break;
    }
    return s;
  };
  var toObject = (e) => {
    let t = {};
    return forEach(e, (e2 = {}) => {
      let n = e2.key, s = e2.value;
      t[n] = s;
    }), t;
  };
  var decodeBase64 = function(e) {
    var t = String.fromCharCode;
    let n = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=", s = "", o = 0, r, a, d, c, m, p, l;
    for (e = e.replace(/[^A-Za-z0-9\+\/\=]/g, ""); o < e.length; ) c = n.indexOf(e.charAt(o++)), m = n.indexOf(e.charAt(o++)), p = n.indexOf(e.charAt(o++)), l = n.indexOf(e.charAt(o++)), r = c << 2 | m >> 4, a = (15 & m) << 4 | p >> 2, d = (3 & p) << 6 | l, s += t(r), 64 !== p && (s += t(a)), 64 !== l && (s += t(d));
    return s = decodeURIComponent(escape(s)), s;
  };
  var isContinuous = (e, t) => {
    e.sort((e2, n) => e2[t] - n[t]);
    for (let n = 0; n < e.length - 1; n++) if (!isEmpty(e[n + 1][t]) && e[n + 1][t] !== e[n][t] + 1) return false;
    return true;
  };
  var isBase64 = (e) => {
    var t = /^([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{3}=|[A-Za-z0-9+/]{2}==)?$/;
    return t.test(e);
  };
  function iterator(e, t) {
    let n = () => {
      let s = e.splice(0, 1);
      if (!isEmpty(s)) {
        let o = isEqual(e.length, 0);
        t(s[0], n, o);
      }
    };
    n();
  }
  function formatTime(e, t = "yyyy-MM-dd hh:mm:ss") {
    var n = Math.floor;
    let s = new Date(e);
    var i = {
      "M+": s.getMonth() + 1,
      // 月份
      "d+": s.getDate(),
      // 日
      "h+": s.getHours(),
      // 小时
      "m+": s.getMinutes(),
      // 分
      "s+": s.getSeconds(),
      // 秒
      "q+": n((s.getMonth() + 3) / 3),
      // 季度
      S: s.getMilliseconds()
      // 毫秒
    };
    for (var o in /(y+)/.test(t) && (t = t.replace(RegExp.$1, (s.getFullYear() + "").substr(4 - RegExp.$1.length))), i) new RegExp("(" + o + ")").test(t) && (t = t.replace(RegExp.$1, 1 == RegExp.$1.length ? i[o] : ("00" + i[o]).substr(("" + i[o]).length)));
    return t;
  }
  function isValidHMTime(e) {
    const t = /^([01]?[0-9]|2[0-3]):[0-5][0-9]$/;
    return t.test(e);
  }
  function getRandoms(e) {
    return Array(e).fill(0).map(() => Math.floor(10 * Math.random()));
  }
  var groupBy = (e, t) => {
    let n = {};
    return forEach(e, (e2) => {
      let s = [];
      forEach(e2, (e3, n2) => {
        isInclude(t, n2) && s.push(e3);
      });
      let o = s.join("_"), i = n[o] || [];
      i.push(e2), n[o] = i;
    }), n;
  };
  var getDeviceID = () => "xxxxxxxxxxxxxxxxxxxx".replace(/[xy]/g, function(e) {
    let t = 0 | 16 * Math.random(), n = "x" == e ? t : 8 | 3 & t;
    return n.toString(16);
  });
  function formatToQueryStr(e) {
    return Object.entries(e).filter(([e2, t]) => t !== void 0).map(([e2, t]) => {
      const n = encodeURIComponent(e2), s = encodeURIComponent(t ?? "");
      return `${n}=${s}`;
    }).join("&");
  }
  function max(e, t) {
    return isArray(e) && 0 !== e.length ? 1 === e.length ? e[0] : e.reduce((e2, n) => {
      const s = +e2[t] || 0, o = +n[t] || 0;
      return o > s ? n : e2;
    }, e[0]) : e;
  }
  function getBrowserVersion() {
    return navigator.appVersion;
  }
  var utils = { Prosumer, Observer, isUndefined, isBoolean, isString, isObject, isArray, isFunction, isFile, stringify, parse, rename, extend, clone: clone$1, deferred, Defer, forEach, templateFormat, isContain, noop, Cache: Cache$1, map, filter, uniq, some, isEqual, isEmpty, toJSON, isInclude, isNull, isNumber, toArray, Index, getBrowser, getUUID, getProtocol, sort, find, quickSort, toObject, decodeBase64, isContinuous, isBase64, iterator, formatTime, isValidHMTime, getRandoms, groupBy, isNaN: _isNaN, getDeviceID, formatToQueryStr, isAsyncFunction, max, getBrowserVersion };
  function Emitter() {
    let e = {}, t = {}, n = (t2, n2) => {
      let s2 = e[t2] || [];
      s2.push(n2);
      let o2 = {};
      o2[t2] = s2, utils.extend(e, o2);
    }, s = (e2, n2) => {
      t[e2] = n2;
    }, o = (n2) => {
      delete e[n2], delete t[n2];
    }, i = (n2, s2) => {
      let o2 = e[n2] || [];
      s2 = utils.isArray(s2) ? s2 : [s2], utils.forEach(o2, (e2) => {
        e2(...s2);
      });
      let i2 = t[n2] || utils.noop;
      i2(...s2);
    }, r = () => {
      utils.forEach(e, (t2, n2) => {
        delete e[n2];
      });
    };
    return { on: n, off: o, emit: i, clear: r, once: s };
  }
  var STORAGE = {
    PREFIX: "suprjj_im",
    NAVI: "navi",
    SYNC_CHATROOM_RECEIVED_MSG_TIME: "sync_chatroom_received_msg_time",
    SYNC_CHATROOM_ATTR_TIME: "sync_chatroom_attr_time",
    CLIENT_SESSION: "jgim_client_session",
    CRYPTO_RANDOM: "jg_crypto_randowm",
    //PC 端有同样的 KEY，如果修改 VALUE，需要一起修改
    SYNC_CONVERSATION_TIME: "sync_conversation_time",
    SYNC_RECEIVED_MSG_TIME: "sync_received_msg_time",
    SYNC_SENT_MSG_TIME: "sync_sent_msg_time",
    APP_DEVICE: "app_device"
  };
  var HEART_TIMEOUT = 1e4;
  var SYNC_MESSAGE_TIME = 18e4;
  var CONNECT_ACK_INDEX = "c_conn_ack_index";
  var PONG_INDEX = "c_pong_index";
  var SIGNAL_NAME = {
    CMD_RECEIVED: "cmd_inner_receive",
    CMD_CHATROOM_ATTR_RECEIVED: "cmd_inner_chatroom_attr_receive",
    CMD_CHATROOM_DESTROY: "cmd_inner_chatroom_destroy",
    CMD_SYNC_CONVERSATIONS_PROGRESS: "cmd_inner_sync_conversations_progress",
    CMD_SYNC_CONVERSATION_FINISHED: "cmd_inner_sync_conversations_finished",
    CMD_CONVERSATION_CHANGED: "cmd_inner_conversation_changed",
    CONN_CHANGED: "conn_inner_changed",
    CMD_SYNC_TAG_FINISHED: "cmd_inner_sync_tags_finished",
    CMD_CHATROOM_EVENT: "cmd_inner_chatroom_event",
    CMD_CHATROOM_REJOIN: "cmd_inner_chatroom_rejoin",
    CMD_RTC_INVITE_EVENT: "cmd_inner_rtc_invite_event",
    CMD_RTC_ROOM_EVENT: "cmd_inner_rtc_room_event",
    CMD_STREAM_APPENDED: "cmd_innter_stream_appended",
    CMD_STREAM_COMPLETED: "cmd_innter_stream_completed",
    // 与下行信令进行匹配，在 io.js 中进行派发
    S_CONNECT_ACK: "s_connect_ack",
    S_DISCONNECT: "s_disconnect",
    S_PUBLICH_ACK: "s_publish_ack",
    S_QUERY_ACK: "s_query_ack",
    S_NTF: "s_ntf",
    S_CHATROOM_USER_NTF: "s_c_user_ntf",
    S_RTC_INVITE_NTF: "s_rtc_invite_ntf",
    S_RTC_ROOM_EVENT: "s_rtc_room_event_ntf",
    S_STREAM_EVENT: "s_stream_event",
    // PC 端自定义通知
    S_SYNC_CONVERSATION_NTF: "s_sync_conversation_ntf",
    S_PONG: "s_pong",
    CLIENT_CLEAR_MEMORY_CACHE: "cmd_clear_memory_cache"
  };
  var PLATFORM = { WEB: "Web", DESKTOP: "PC" };
  var MSG_TOP_ACTION_TYPE = { ADD: 0, REMOVE: 1 };
  var SIGNAL_CMD = { CONNECT: 0, CONNECT_ACK: 1, DISCONNECT: 2, PUBLISH: 3, PUBLISH_ACK: 4, QUERY: 5, QUERY_ACK: 6, QUERY_CONFIRM: 7, PING: 8, PONG: 9 };
  var QOS = { YES: 1, NO: 0 };
  var FUNC_PARAM_CHECKER = { CONNECT: [{ name: "token" }], SENDMSG: [{ name: "conversationType" }, { name: "conversationId" }, { name: "content" }, { name: "name" }], INSERT_MESSAGE: [{ name: "conversationType" }, { name: "conversationId" }, { name: "content" }, { name: "name" }, { name: "sentState" }, { name: "sender", type: "Object" }], GETMSGS: [{ name: "conversationType" }, { name: "conversationId" }], GETMSG: [{ name: "conversationType" }, { name: "conversationId" }, { name: "messageIds", type: "Array" }], REMOVEMSG: [{ name: "conversationType" }, { name: "conversationId" }, { name: "messageId" }], CLEARMSG: [{ name: "conversationType" }, { name: "conversationId" }, { name: "time", type: "Number" }], REMOVE_MSGS: [{ name: "conversationType" }, { name: "conversationId" }, { name: "sentTime", type: "Number" }, { name: "tid" }, { name: "messageIndex" }], RECALLMSG: [{ name: "conversationType" }, { name: "conversationId" }, { name: "messageId" }, { name: "sentTime" }], READMESSAGE: [{ name: "conversationType" }, { name: "conversationId" }, { name: "sentTime", type: "Number" }, { name: "unreadIndex" }], GET_MESSAGE_READ_DETAILS: [{ name: "conversationType" }, { name: "conversationId" }, { name: "messageId" }], UPDATEMESSAGE: [{ name: "conversationType" }, { name: "conversationId" }, { name: "tid" }, { name: "sentTime" }, { name: "messageId" }, { name: "content" }, { name: "msgName" }], GET_MENTIOIN_MESSAGES: [{ name: "conversationType" }, { name: "conversationId" }], SEARCH_MESSAGES: [{ name: "keywords", type: "Array" }], SEARCH_CONVERSATION_MSG: [{ name: "keyword", type: "String" }, { name: "conversationType" }, { name: "conversationId" }], SEARCH_GLOBAL_MSG: [{ name: "keyword", type: "String" }], UPDATE_MESSAGE_ATTR: [{ name: "tid" }, { name: "attribute", type: "String" }], SET_MESSAGE_SEARCH_CONTENT: [{ name: "tid" }, { name: "content", type: "String" }], UPLOAD_PUSH_TOKEN: [{ name: "deviceId" }, { name: "platform" }, { name: "pushChannel" }, { name: "pushToken" }, { name: "packageName" }], SWITCH_PUSH: [{ name: "isOpen" }], SUB_USER_STATUS: [{ name: "userIds", type: "Array" }], GET_USER_STATUS: [{ name: "userIds", type: "Array" }], GET_FILE_TOKEN: [{ name: "type" }], SEND_FILE_MESSAGE: [{ name: "conversationType" }, { name: "conversationId" }, { name: "content", type: "Object" }], SEND_MERGE_MESSAGE: [{ name: "conversationType" }, { name: "conversationId" }, { name: "title" }, { name: "previewList", type: "Array" }, { name: "messages", type: "Array", children: [{ name: "conversationType" }, { name: "conversationId" }, { name: "messageId" }, { name: "sentTime" }, { name: "messageIndex" }] }], GET_MERGE_MESSAGES: [{ name: "messageId" }], GET_FIRST_UNREAD_MSG: [{ name: "conversationType" }, { name: "conversationId" }], SUBSCRIBE_MESSAGE: [{ name: "conversationType" }, { name: "conversationId" }], GETCONVERSATIONS: [{ name: "limit" }], GETCONVERSATION: [{ name: "conversationType" }, { name: "conversationId" }], MARK_UNREAD: [{ name: "conversationType" }, { name: "conversationId" }, { name: "unreadTag", type: "Number" }], GET_TOTAL_UNREADCOUNT: [{ name: "ignoreConversations", type: "Array", children: [{ name: "conversationType" }, { name: "conversationId" }] }], SET_ALL_DISTURB: [
    { name: "type" }
    // { name: 'timezone' }, 
    // { 
    //   name: 'times', 
    //   type: 'Array',
    //   children: [
    //     { name: 'start', type: 'String' },
    //     { name: 'end', type: 'String' },
    //   ]
    // }
  ], CLEARUNREADCOUNT: [{ name: "conversationType" }, { name: "conversationId" }, { name: "unreadIndex" }], SET_DRAFT: [{ name: "conversationType" }, { name: "conversationId" }, { name: "draft" }], GET_DRAFT: [{ name: "conversationType" }, { name: "conversationId" }], REMOVECONVERSATION: [{ name: "conversationType" }, { name: "conversationId" }], INSERTCONVERSATION: [{ name: "conversationType" }, { name: "conversationId" }], GET_CONVERSATION: [{ name: "conversationType" }, { name: "conversationId" }], MUTE_CONVERSATION: [{ name: "conversationType" }, { name: "conversationId" }, { name: "undisturbType" }], SET_TOP_CONVERSATION: [{ name: "conversationType" }, { name: "conversationId" }, { name: "isTop" }], UNTOP_CONVERSATION: [{ name: "conversationType" }, { name: "conversationId" }], JOINCHATROOM: [{ name: "id", type: "String" }], QUITCHATROOM: [{ name: "id", type: "String" }], SET_CHATROOM_ATTRS: [{ name: "id", type: "String" }, { name: "attributes", type: "Array", children: [{ name: "key" }, { name: "value" }] }], REMOVE_CHATROOM_ATTRS: [{ name: "id", type: "String" }, { name: "attributes", type: "Array", children: [{ name: "key" }] }], GET_CHATROOM_ATTRS: [{ name: "id", type: "String" }, { name: "attributes", type: "Array", children: [{ name: "key" }] }], GET_ALL_CHATROOM_ATTRS: [{ name: "id", type: "String" }], ADD_MSG_REACTION: [{ name: "conversationType" }, { name: "conversationId" }, { name: "messageId" }, { name: "reactionId", type: "String" }], REMOVE_MSG_REACTION: [{ name: "conversationType" }, { name: "conversationId" }, { name: "messageId" }, { name: "reactionId", type: "String" }], TRANSLATE: [{ name: "sourceLang" }, { name: "targetLang" }, { name: "content", type: "Object" }], SET_TOP_MESSAGE: [{ name: "conversationType" }, { name: "conversationId" }, { name: "messageId" }], GET_TOP_MESSAGE: [{ name: "conversationType" }, { name: "conversationId" }], ADD_FAVORITE_MESSAGE: [{ name: "messages", type: "Array", children: [{ name: "conversationType" }, { name: "conversationId" }, { name: "senderId" }, { name: "messageId" }] }], CREATE_CONVERSATION_TAG: [{ name: "id", type: "String" }, { name: "name", type: "String" }], REMOVE_CONVERSATION_TAG: [{ name: "id", type: "String" }], ADD_CONVERSATION_TO_TAG: [{ name: "id", type: "String" }, { name: "conversations", type: "Array", children: [{ name: "conversationId" }, { name: "conversationType" }] }], REMOVE_CONVERSATION_FROM_TAG: [{ name: "id", type: "String" }, { name: "conversations", type: "Array", children: [{ name: "conversationId" }, { name: "conversationType" }] }], ADD_MOMENT: [], REMOVE_MOMENT: [{ name: "momentIds", type: "Array" }], GET_MOMENT_LIST: [], GET_MOMENT_INFO: [{ name: "momentId", type: "String" }], ADD_COMMENT: [{ name: "momentId", type: "String" }, { name: "content", type: "Object" }], REMOVE_COMMENT: [{ name: "momentId", type: "String" }, { name: "commentIds", type: "Array" }], GET_COMMENT_LIST: [{ name: "momentId", type: "String" }], ADD_REACTION: [{ name: "momentId", type: "String" }, { name: "reaction", type: "Object" }], DELETE_REACTION: [{ name: "momentId", type: "String" }, { name: "reaction", type: "Object" }], GET_REACTION_LIST: [{ name: "momentId", type: "String" }] };
  var COMMAND_TOPICS = { HISTORY_MESSAGES: "qry_hismsgs", CONVERSATIONS: "qry_convers", PUBLIC_CONVERSATIONS: "qry_pc_convers", QUERY_TOP_CONVERSATIONS: "qry_top_convers", SYNC_CONVERSATIONS: "sync_convers", SYNC_MESSAGES: "sync_msgs", RECALL: "recall_msg", GET_MENTION_MSGS: "qry_mention_msgs", NTF: "ntf", MSG: "msg", STREAM_MSG: "stream_msg", CHATROOM_USER_NTF: "c_user_ntf", SEND_GROUP: "g_msg", SEND_PRIVATE: "p_msg", SEND_CHATROOM: "c_msg", GET_MERGE_MSGS: "qry_merged_msgs", GET_TOP_MSG: "get_top_msg", SET_TOP_MSG: "set_top_msg", DEL_TOP_MSG: "del_top_msg", MSG_ADD_FAVORITE: "add_favorite_msgs", MSG_REMOVE_FAVORITE: "del_favorite_msgs", MSG_QRY_FAVORITE: "qry_favorite_msgs", MSG_CONVERSATION_SEARCH: "msg_search", MSG_GLOBAL_SEARCH: "msg_global_search", GET_FIRST_UNREAD_MSG: "qry_first_unread_msg", CLEAR_UNREAD: "clear_unread", REMOVE_CONVERSATION: "del_convers", INSERT_CONVERSATION: "add_conver", GET_CONVERSATION: "qry_conver", MUTE_CONVERSATION: "undisturb_convers", TOP_CONVERSATION: "top_convers", GET_UNREAD_TOTLAL_CONVERSATION: "qry_total_unread_count", CLEAR_UNREAD_TOTLAL_CONVERSATION: "clear_total_unread", MARK_CONVERSATION_UNREAD: "mark_unread", SET_ALL_DISTURB: "set_user_undisturb", GET_ALL_DISTURB: "get_user_undisturb", READ_MESSAGE: "mark_read", GET_READ_MESSAGE_DETAIL: "qry_read_detail", UPDATE_MESSAGE: "modify_msg", CLEAR_MESSAGE: "clean_hismsg", REMOVE_MESSAGE: "del_msg", GET_MSG_BY_IDS: "qry_hismsg_by_ids", GET_FILE_TOKEN: "file_cred", BATCH_TRANSLATE: "batch_trans", GET_USER_INFO: "qry_user_info", SUB_USER_STATUS: "sub_user_status", GET_USER_STATUS: "qry_user_status", JOIN_CHATROOM: "c_join", QUIT_CHATROOM: "c_quit", SYNC_CHATROOM_MESSAGES: "c_sync_msgs", SYNC_CHATROOM_ATTRS: "c_sync_atts", SET_CHATROOM_ATTRIBUTES: "c_batch_add_att", REMOVE_CHATROOM_ATTRIBUTES: "c_batch_del_att", GET_CHATROOM_ATTRIBUTES: "fake_c_get_one", GET_ALL_CHATROOM_ATTRIBUTES: "fake_c_get_all", ADD_MSG_REACTION: "msg_exset", REMOVE_MSG_REACTION: "del_msg_exset", CONVERSATION_TAG_ADD: "tag_add_convers", CONVERSATION_TAG_REMOVE: "tag_del_convers", TAG_QUERY: "qry_user_conver_tags", TAG_REMOVE: "del_user_conver_tags", TAG_CREATE: "create_user_conver_tags", RTC_CREATE_ROOM: "rtc_create", RTC_JOIN_ROOM: "rtc_join", RTC_QUIT_ROOM: "rtc_quit", RTC_ACCEPT: "rtc_accept", RTC_HANGUP: "rtc_hangup", RTC_QRY_ROOM: "rtc_qry", RTC_PING: "rtc_ping", RTC_INVITE: "rtc_invite", RTC_UPDATE_STATE: "rtc_upd_state", RTC_INVITE_EVENT: "rtc_invite_event", RTC_ROOM_EVENT: "rtc_room_event", UPLOAD_PUSH_TOKEN: "reg_push_token", SWITCH_PUSH: "push_switch", SUB_STREAM_MSGS: "sub_stream_msg" };
  var NOTIFY_TYPE = { DEFAULT: 0, MSG: 1, CHATROOM: 2, CHATROOM_ATTR: 3, CHATROOM_EVENT: 4, CHATROOM_DESTORY: 5 };
  var CONNECT_TOOL = { START_TIME: "connect_start_time", RECONNECT_FREQUENCY: "reconnect_frequency", RECONNECT_COUNT: "reconnect_count" };
  var LOG_LEVEL = { NONE: 0, FATAL: 1, ERROR: 2, WARN: 3, INFO: 4, DEBUG: 5, VERBOSE: 6 };
  var LOG_MODULE = { INIT: "J-Init", DB_OPEN: "DB-Open", DB_CLOSE: "DB-Close", PB_PARSE: "PB-Parse", PB_MATCH: "PB-Match", WS_RECEIVE: "WS-Receive", WS_SEND: "WS-Send", WS_CONNECT: "WS-Connect", NAV_START: "Nav-Start", NAV_REQEST: "Nav-Request", HB_START: "HB-Start", HB_STOP: "HB-Stop", CON_CONNECT: "CON-Connect", CON_STATUS: "CON-Status", CON_DISCONNECT: "CON-Disconnect", CON_TOKEN: "CON-Token", CON_RECONNECT: "CON-Reconnect", MSG_SYNC: "MSG-Sync", MSG_DELETE: "MSG-Delete", MSG_RECALL: "MSG-Recall", MSG_CLEAR: "MSG-Clear", MSG_GROUP_READ_DETAIL: "MSG-GroupReadDetail", MSG_GET_LIST: "MSG-Get", MSG_GET_MERGE: "MSG-GetMerge", MSG_GET_MENTION: "MSG-GetMention", MSG_REGISTER: "MSG-Register", MSG_SEND: "MSG-ST", MSG_SEND_MASS: "MSG-ST-MASS", MSG_SEND_MERGE: "MSG-ST-MERGE", MSG_SEND_FILE: "MSG-ST-FILE", MSG_RECEIVE: "MSG-ST-RECEIVE", MSG_UPDATE: "MSG-UPDATE", CHATROOM_ATTR_RECEIVE: "CHATROOM_ATTR_RECEIVE", CHATROOM_ATTR_SET: "CHATROOM_ATTR_SET", CHATROOM_ATTR_REMOVE: "CHATROOM_ATTR_REMOVE", CHATROOM_USER_REJOIN: "CHATROOM_USER_REJOIN", CHATROOM_USER_JOIN: "CHATROOM_USER_JOIN", CHATROOM_USER_QUIT: "CHATROOM_USER_QUIT", CHATROOM_SERVER_EVENT: "CHATROOM_SERVER_EVENT", CHATROOM_DESTORYED: "CHATROOM_DESTORYED", CONV_SYNC: "CONV-Sync", CONV_DELETE: "CONV-Delete", CONV_CLEAR_UNREAD: "CONV-ClearUnread", CONV_CLEAR_TOTAL: "CONV-ClearTotal", CONV_MUTE: "CONV-Mute", CONV_TOP: "CONV-Top" };
  var CHATROOM_ATTR_OP_TYPE = { NONE: 0, ADD: 1, DEL: 2 };
  var CHATROOM_EVENT_TYPE = { JOIN: 0, QUIT: 1, KICK: 2, FALLOUT: 3 };
  var MEDIA_TYPE = { AUDIO: 0, VIDEO: 1 };
  var EVENT = { STATE_CHANGED: "state_changed", MESSAGE_RECEIVED: "message_received", MESSAGE_RECALLED: "message_recalled", MESSAGE_UPDATED: "message_updated", MESSAGE_SET_TOP: "message_set_top", MESSAGE_READ: "message_read", MESSAGE_REMOVED: "message_removed", MESSAGE_CLEAN: "message_clean", MESSAGE_CLEAN_SOMEONE: "message_clean_someone", MESSAGE_REACTION_CHANGED: "message_reaction_changed", TAG_CREATED: "tag_created", TAG_ADDED: "tag_added", TAG_REMOVED: "tag_removed", TAG_CHANGED: "tag_changed", TAG_CONVERSATION_ADDED: "tag_conversation_added", TAG_CONVERSATION_REMOVED: "tag_conversation_removed", CONVERSATION_SYNC_FINISHED: "conversation_sync_finished", CONVERSATION_UNDISTURBED: "conversation_undisturb", CONVERSATION_TOP: "conversation_top", CONVERSATION_CLEARUNREAD: "conversation_clearunead", CLEAR_TOTAL_UNREADCOUNT: "conversation_total_unreadcount", CONVERSATION_CHANGED: "conversation_changed", CONVERSATION_ADDED: "conversation_added", CONVERSATION_REMOVED: "conversation_removed", CHATROOM_ATTRIBUTE_UPDATED: "chatroom_attr_updated", CHATROOM_ATTRIBUTE_DELETED: "chatroom_attr_deleted", CHATROOM_DESTROYED: "chatroom_destroyed", CHATROOM_USER_QUIT: "chatroom_user_quit", CHATROOM_USER_KICKED: "chatroom_user_kicked", RTC_ROOM_EVENT: "rtc_room_event", RTC_INVITE_EVENT: "rtc_invite_event", RTC_FINISHED_1V1_EVENT: "rtc_finished_1v1_event", STREAM_APPENDED: "stream_appended", STREAM_COMPLETED: "stream_completed", USER_STATUS_CHANGED: "user_status_changed" };
  var CONNECT_STATE = { CONNECTED: 0, CONNECTING: 1, DISCONNECTED: 2, CONNECT_FAILED: 3, DB_OPENED: 4, DB_CLOSED: 5, RECONNECTING: 6 };
  var CONVERATION_TYPE = { PRIVATE: 1, GROUP: 2, CHATROOM: 3, SYSTEM: 4, PUBLICH: 7, SUBSTATUS: 8 };
  var MESSAGE_ORDER = {
    // 获取新的历史消息
    FORWARD: 1,
    // 获取旧的历史消息
    BACKWARD: 0
  };
  var CONVERSATION_ORDER = { FORWARD: 0, BACKWARD: 1 };
  var MENTION_ORDER = { FORWARD: 1, BACKWARD: 0 };
  var UPLOAD_TYPE = { NONE: 0, QINIU: 1, ALI: 4, S3: 2, MINIO: 3 };
  var UNDISTURB_TYPE = { DISTURB: 1, UNDISTURB: 0 };
  var ErrorMessages = [{ code: 0, msg: "\u94FE\u63A5\u6210\u529F", name: "CONNECT_SUCCESS" }, { code: 11e3, msg: "\u9ED8\u8BA4\u9519\u8BEF", name: "CONNECT_ERROR" }, { code: 11001, msg: "\u672A\u4F20 Appkey", name: "CONNECT_APPKEY_IS_REQUIRE" }, { code: 11002, msg: "\u672A\u4F20 Token", name: "CONNECT_TOKEN_NOT_EXISTS" }, { code: 11003, msg: "Appkey \u4E0D\u5B58\u5728", name: "CONNECT_APPKEY_NOT_EXISTS" }, { code: 11004, msg: "Token \u4E0D\u5408\u6CD5", name: "CONNECT_TOKEN_ILLEGAL" }, { code: 11005, msg: "Token \u672A\u6388\u6743", name: "CONNECT_TOKEN_UNAUTHORIZED" }, { code: 11006, msg: "Token \u5DF2\u8FC7\u671F", name: "CONNECT_TOKEN_EXPIRE" }, { code: 11007, msg: "\u9700\u8981\u91CD\u5B9A\u5411", name: "CONNECT_REDIRECT" }, { code: 11008, msg: "\u4E0D\u652F\u6301\u7684\u5E73\u53F0\u7C7B\u578B", name: "CONNECT_UNSUPPORT_PLATFORM" }, { code: 11009, msg: "App \u5DF2\u5C01\u7981", name: "CONNECT_APP_BLOCKED" }, { code: 11010, msg: "\u7528\u6237\u5DF2\u5C01\u7981", name: "CONNECT_USER_BLOCKED" }, { code: 11011, msg: "\u88AB\u8E22\u4E0B\u7EBF", name: "CONNECT_USER_KICKED" }, { code: 11012, msg: "\u6CE8\u9500\u4E0B\u7EBF", name: "CONNECT_USER_LOGOUT" }, { code: 11013, msg: "\u4E0D\u652F\u6301\u7684\u4FE1\u4EE4", name: "CONNECT_SIGNAL_UNSUPPORT" }, { code: 11014, msg: "\u63A5\u53E3\u8C03\u7528\u8D85\u9891\uFF0C\u9ED8\u8BA4 100 \u6B21/\u79D2", name: "COMMAND_OVER_FREQUENCY" }, { code: 11020, msg: "\u5B89\u5168\u57DF\u540D\u6821\u9A8C\u5931\u8D25", name: "CONNECT_SECURITY_DOMAIN_ERROR" }, { code: 10102, msg: "\u7528\u6237\u4E0D\u5B58\u5728", name: "CONNECT_USER_NOT_EXISTS" }, { code: 10104, msg: "\u65F6\u533A\u4E0D\u5408\u6CD5", name: "PARAMS_TIMEZONE_ILLEGAL" }, { code: 12004, msg: "\u6D88\u606F\u683C\u5F0F\u4E0D\u5408\u6CD5", name: "PARAMS_MESSAGE_ILLEGAL" }, { code: 12005, msg: "\u5F53\u524D\u7528\u6237\u88AB\u5BF9\u65B9\u62C9\u9ED1", name: "REJECTED_BY_BLACKLIST" }, { code: 12006, msg: "\u6D88\u606F\u6269\u5C55\uFF0C\u5B57\u6BB5\u91CD\u590D", name: "KV_DUPLICATION" }, { code: 12007, msg: "\u6D88\u606F\u547D\u4E2D\u654F\u611F\u8BCD\u7B56\u7565\uFF0C\u88AB\u62E6\u622A", name: "MESSAGE_SENSITIVE_WORDS" }, { code: 13002, msg: "\u7528\u6237\u4E0D\u662F\u7FA4\u7EC4\u6210\u5458", name: "GROUP_NOT_GROUP_MEMBER" }, { code: 13003, msg: "\u7FA4\u7EC4\u88AB\u7981\u8A00", name: "GROUP_BANNED" }, { code: 13004, msg: "\u7FA4\u6210\u5458\u88AB\u7981\u8A00", name: "GROUP_MEMBER_BANNED" }, { code: 13005, msg: "\u7FA4\u6210\u5458\u6570\u91CF\u5DF2\u8FBE\u4E0A\u9650", name: "GROUP_MEMBER_OVERFLOW" }, { code: 14004, msg: "\u804A\u5929\u5BA4\u5C5E\u6027\u4E0D\u5B58\u5728", name: "CHATROOM_KV_NOT_EXISTS" }, { code: 14006, msg: "\u804A\u5929\u5BA4\u5DF2\u88AB\u9500\u6BC1", name: "CHATROOM_DESTROY" }, { code: 14007, msg: "\u5F53\u524D\u7528\u6237\u5DF2\u88AB\u7981\u8A00", name: "CHATROOM_MEMBER_BANNED" }, { code: 14008, msg: "\u5F53\u524D\u7528\u6237\u5DF2\u88AB\u5C01\u7981", name: "CHATROOM_MEMBER_BLOCKED" }, { code: 14001, msg: "\u672A\u52A0\u5165\u804A\u5929\u5BA4", name: "CHATROOM_NOT_JOIN" }, { code: 14002, msg: "\u804A\u5929\u5BA4\u5C5E\u6027\u4E2A\u6570\u8D85\u9650\u5236", name: "CHATROOM_ATTR_EXCEED_LIMIT" }, { code: 14003, msg: "\u4E0D\u53EF\u64CD\u4F5C\u5176\u5B83\u6210\u5458\u8BBE\u7F6E\u7684\u804A\u5929\u5BA4\u5C5E\u6027", name: "CHATROOM_ATTR_EXISTS" }, { code: 14005, msg: "\u804A\u5929\u5BA4\u4E0D\u5B58\u5728", name: "CHATROOM_NOT_EXISTS" }, { code: 11100, msg: "\u5165\u53C2pb\u89E3\u6790\u5931\u8D25", name: "PB_ERROR" }, { code: 13001, msg: "\u7FA4\u7EC4\u4E0D\u5B58\u5728", name: "GROUP_NOT_EXISTS" }, { code: 21e3, msg: "\u7981\u6B62\u8FDE\u63A5", name: "CONNECT_FORBIDDEN" }, { code: 25e3, msg: "\u53C2\u6570\u7F3A\u5931\uFF0C\u8BF7\u68C0\u67E5\u4F20\u5165\u53C2\u6570", name: "ILLEGAL_PARAMS" }, { code: 25001, msg: "\u8FDE\u63A5\u5DF2\u5B58\u5728", name: "CONNECTION_EXISTS" }, { code: 25002, msg: "\u8FDE\u63A5\u4E0D\u5B58\u5728", name: "CONNECTION_NOT_READY" }, { code: 25003, msg: "\u53C2\u6570\u7C7B\u578B\u4E0D\u6B63\u786E", name: "ILLEGAL_TYPE_PARAMS" }, { code: 25004, msg: "\u8FDE\u63A5\u5F02\u5E38,\u4FE1\u4EE4\u53D1\u9001\u8D85\u65F6", name: "COMMAND_FAILED" }, { code: 25005, msg: "\u4E0A\u4F20\u6587\u4EF6\u7EC4\u4EF6\u4E3A\u7A7A", name: "UPLOAD_PLUGIN_ERROR" }, { code: 25006, msg: "\u4E0A\u4F20\u6587\u4EF6\u7EC4\u4EF6\u4E0E OSS \u5B58\u50A8\u4E0D\u4E00\u81F4", name: "UPLOAD_PLUGIN_NOTMATCH" }, { code: 25007, msg: "\u6587\u4EF6\u4E0A\u4F20\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5", name: "UPLOADING_FILE_ERROR" }, { code: 25008, msg: "\u5355\u6B21\u5408\u5E76\u8F6C\u53D1\u6D88\u606F\u6761\u6570\u4E0A\u9650\u4E3A 20 \u6761", name: "TRANSFER_MESSAGE_COUNT_EXCEED" }, { code: 25009, msg: "\u672A\u5EFA\u7ACB\u672C\u5730\u6570\u636E\u5E93\u8FDE\u63A5\uFF0C\u8BF7\u4F18\u5148\u8C03\u7528\u8FDE\u63A5\u65B9\u6CD5", name: "DATABASE_NOT_OPENED" }, { code: 25010, msg: "Web SDK \u65B9\u6CD5\u672A\u5B9E\u73B0\uFF0C\u8BF7\u786E\u5B9A\u4F7F\u7528 PC SDK \u8C03\u7528", name: "SDK_FUNC_NOT_DEFINED" }, { code: 25011, msg: "\u5F15\u7528\u6D88\u606F\u5FC5\u987B\u4F20\u5165\u5B8C\u6210\u7684 Message \u5BF9\u8C61", name: "SEND_REFER_MESSAGE_ERROR" }, { code: 25012, msg: "IM \u670D\u52A1\u8FDE\u63A5\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u5F53\u524D\u8BBE\u5907\u7F51\u7EDC\u662F\u5426\u53EF\u7528", name: "IM_SERVER_CONNECT_ERROR" }, { code: 25013, msg: "\u53C2\u6570\u4E0D\u53EF\u4E3A\u7A7A\uFF0C\u8BF7\u68C0\u67E5\u4F20\u5165\u53C2\u6570", name: "ILLEGAL_PARAMS_EMPTY" }, { code: 25014, msg: "SDK \u5185\u90E8\u6B63\u5728\u8FDE\u63A5\uFF0C\u65E0\u9700\u91CD\u590D\u8C03\u7528 connect \u65B9\u6CD5", name: "REPREAT_CONNECTION" }, { code: 25015, msg: "\u6D88\u606F\u91CD\u590D\u53D1\u9001\uFF0C\u76F8\u540C\u7684 tid \u4E14\u6B63\u5728\u53D1\u9001\u4E2D\uFF0C\u65E0\u9700\u518D\u6B21\u53D1\u9001\u6D88\u606F", name: "MESSAGE_SEND_REPETITION" }, { code: 25016, msg: "\u9605\u8BFB\u540E\u9500\u6BC1\u6D88\u606F\u65F6\u95F4\u957F\u5EA6\u5FC5\u987B\u5927\u4E8E 0 ms", name: "MESSAGE_LIFETIME_AFTER_READ_ERROR" }, { code: 25017, msg: "\u5B9A\u65F6\u5220\u9664\u6D88\u606F\u65F6\u95F4\u957F\u5EA6\u5FC5\u987B\u5927\u4E8E 0 ms", name: "MESSAGE_LIFETIME_ERROR" }, { code: 21200, msg: "\u6D88\u606F\u64A4\u56DE\u6210\u529F", name: "MESSAGE_RECALL_SUCCESS" }, { code: 21300, msg: "\u53D1\u5E03\u670B\u53CB\u5708\u53C2\u6570\u4E0D\u6B63\u786E\uFF0Ccontent \u548C mediaList \u5FC5\u987B\u4E8C\u9009\u4E00\u6216\u90FD\u4F20\u5982", name: "MOMENT_ADD_PARAM_ERROR" }, { code: 21301, msg: "\u53D1\u5E03\u670B\u53CB\u5708\u53C2\u6570\u4E0D\u6B63\u786E\uFF0CmediaList \u5FC5\u987B\u662F\u6570\u7EC4", name: "MOMENT_ADD_PARAM_MDL_ERROR" }, { code: 0, msg: "\u5185\u90E8\u4E1A\u52A1\u8C03\u7528\u6210\u529F", name: "COMMAND_SUCCESS" }];
  function getErrorType() {
    let e = {};
    return utils.forEach(ErrorMessages, (t) => {
      let { name: n, code: s, msg: o } = t;
      e[n] = { code: s, msg: o };
    }), e;
  }
  var ErrorType = getErrorType();
  var MESSAGE_TYPE = {
    TEXT: "jg:text",
    STREAM_TEXT: "jg:streamtext",
    STREAM_APPEND: "jg:streamappend",
    IMAGE: "jg:img",
    VOICE: "jg:voice",
    VIDEO: "jg:video",
    FILE: "jg:file",
    MERGE: "jg:merge",
    RECALL: "jg:recall",
    RECALL_INFO: "jg:recallinfo",
    READ_MSG: "jg:readntf",
    READ_GROUP_MSG: "jg:grpreadntf",
    MODIFY: "jg:modify",
    CLEAR_MSG: "jg:cleanmsg",
    CLEAR_UNREAD: "jg:clearunread",
    CALL_1V1_FINISHED: "jg:callfinishntf",
    COMMAND_DELETE_MSGS: "jg:delmsgs",
    COMMAND_UNDISTURB: "jg:undisturb",
    COMMAND_TOPCONVERS: "jg:topconvers",
    COMMAND_REMOVE_CONVERS: "jg:delconvers",
    COMMAND_ADD_CONVER: "jg:addconver",
    COMMAND_CLEAR_TOTALUNREAD: "jg:cleartotalunread",
    COMMAND_MARK_UNREAD: "jg:markunread",
    COMMAND_LOG_REPORT: "jg:logcmd",
    COMMAND_MSG_EXSET: "jg:msgexset",
    COMMAND_MSG_SET_TOP: "jg:topmsg",
    COMMAND_RTC_1V1_FINISHED: "jg:callfinishntf",
    COMMAND_STATUS_CHANGED: "jg:onlinechg",
    // 创建 Tag
    COMMAND_CONVERSATION_TAG_CREATE: "jg:createconvertags",
    // 删除 TAG 
    COMMAND_CONVERSATION_TAG_REMOVE: "jg:delconvertags",
    COMMAND_ADD_CONVERSATION_TO_TAG: "jg:tagaddconvers",
    // 删除 TAG 下会话
    COMMAND_REMOVE_CONVERS_FROM_TAG: "jg:tagdelconvers",
    // CLIENT_* 约定为客户端定义适用
    CLIENT_REMOVE_MSGS: "jgc:removemsgs",
    CLIENT_REMOVE_CONVERS: "jgc:removeconvers",
    CLIENT_MARK_UNREAD: "jgc:markunread"
  };
  var MENTION_TYPE = { ALL: 1, SOMEONE: 2, ALL_SOMEONE: 3 };
  var FILE_TYPE = { IMAGE: 1, AUDIO: 2, VIDEO: 3, FILE: 4 };
  var MESSAGE_SENT_STATE = { NONE: 0, SENDING: 1, SUCCESS: 2, FAILED: 3, UPLOADING: 4 };
  var DISCONNECT_TYPE = { DISCONNECT: 1, CLOSE: 2, ERROR: 3, SERVER: 4 };
  var UNREAD_TAG = { READ: 0, UNREAD: 1 };
  var SET_SEARCH_CONTENT_TYPE = { APPEND: 1, REPLACE: 2 };
  var CONVERSATION_TAG = {
    // jg_all: { id: 'jg_all', type: 1, name: '消息' },
    // jg_unread: { id: 'jg_unread', type: 1, name: '未读' },
    // jg_mentionme: { id: 'jg_mentionme', type: 1, name: '@我' },
    // jg_private: { id: 'jg_private', type: 1, name: '单聊' },
    // jg_group: { id: 'jg_group', type: 1, name: '群聊' },
  };
  var CONVERATION_TAG_TYPE = { USER: 0, SYSNTEM: 1, GLOBAL: 2 };
  var RTC_STATE = { NONE: 0, INCOMING: 1, OUTGOING: 2, CONNECTING: 3, CONNECTED: 4 };
  var RTC_ROOM_TYPE = { ONE_ONE: 0, ONE_MORE: 1 };
  var RTC_INVITE_TYPE = { NONE: 0, INVITE: 1, ACCEPT: 2, REJECT: 3, CANCEL: 4, TIMEOUT: 5 };
  var RTC_CHANNEL = { ZEGO: 0 };
  var STREAM_EVENT = { NONE: 0, MESSAGE: 1, FINISHED: 2 };
  var USER_TYPE = { USER: 0, BOT: 1 };
  var CONVERSATION_TOP_TYPE = { BY_TOP_TIME: 0, BY_MESSAGE_TIME: 1 };
  var PLATFORM_TYPE = { ANDROID: 1, IOS: 2, WEB: 3, PC: 4 };
  var PUSH_CHANNEL = { NONE: 0, APPLE: 1, HUAWEI: 2, XIAOMI: 3 };
  var MOMENT_ORDER = {
    // 正序
    ASC: 1,
    // 倒序
    DESC: 0
  };
  var COMMENT_ORDER = {
    // 正序
    ASC: 1,
    // 倒序
    DESC: 0
  };
  var RESPONSE_CODE = { SUCCESS: 0 };
  var USER_STATUS = { ONLINE: 1, OFFLINE: 2 };
  var ENUM = /* @__PURE__ */ Object.freeze({ __proto__: null, STORAGE, HEART_TIMEOUT, SYNC_MESSAGE_TIME, CONNECT_ACK_INDEX, PONG_INDEX, SIGNAL_NAME, PLATFORM, MSG_TOP_ACTION_TYPE, SIGNAL_CMD, QOS, FUNC_PARAM_CHECKER, COMMAND_TOPICS, NOTIFY_TYPE, CONNECT_TOOL, LOG_LEVEL, LOG_MODULE, CHATROOM_ATTR_OP_TYPE, CHATROOM_EVENT_TYPE, MEDIA_TYPE, EVENT, CONNECT_STATE, CONVERATION_TYPE, MESSAGE_ORDER, CONVERSATION_ORDER, MENTION_ORDER, UPLOAD_TYPE, UNDISTURB_TYPE, ErrorMessages, ErrorType, MESSAGE_TYPE, MENTION_TYPE, FILE_TYPE, MESSAGE_SENT_STATE, DISCONNECT_TYPE, UNREAD_TAG, SET_SEARCH_CONTENT_TYPE, CONVERSATION_TAG, CONVERATION_TAG_TYPE, RTC_STATE, RTC_ROOM_TYPE, RTC_INVITE_TYPE, RTC_CHANNEL, STREAM_EVENT, USER_TYPE, CONVERSATION_TOP_TYPE, PLATFORM_TYPE, PUSH_CHANNEL, MOMENT_ORDER, COMMENT_ORDER, RESPONSE_CODE, USER_STATUS });
  function Cache() {
    let e = {}, t = (t2, n2) => {
      e[t2] = n2;
    }, n = (t2) => e[t2] || {}, s = (t2) => {
      delete e[t2];
    }, o = () => {
      e = {};
    }, i = () => e;
    return { set: t, get: n, remove: s, clear: o, getAll: i };
  }
  function WebStorage() {
    return localStorage;
  }
  function UniStorage() {
    let e = (e2) => {
      uni.removeStorageSync(e2);
    }, t = (e2) => uni.getStorageSync(e2), n = (e2, t2) => {
      uni.setStorageSync(e2, t2);
    };
    return { removeItem: e, getItem: t, setItem: n };
  }
  var JStorage = {};
  JStorage = "undefined" == typeof uni ? WebStorage() : UniStorage();
  var JStorage$1 = JStorage;
  var storageCacher = Cache();
  var _storage_private_prefix_ = "";
  var getKey = (e) => `${STORAGE.PREFIX}_${_storage_private_prefix_}_${e}`;
  var set = (e, t) => {
    let n = getKey(e), s = { data: t };
    storageCacher.set(n, s), JStorage$1.setItem(n, utils.toJSON(s));
  };
  var get$1 = (e) => {
    let t = getKey(e), n = storageCacher.get(t), s = n.data;
    if (!utils.isUndefined(s)) return s;
    let o = JStorage$1.getItem(t);
    o = utils.parse(o) || { data: {} }, storageCacher.set(t, o);
    let i = o.data;
    return i;
  };
  var remove$1 = (e) => {
    let t = getKey(e);
    storageCacher.remove(e), JStorage$1.removeItem(t);
  };
  var setPrefix = (e) => {
    _storage_private_prefix_ = e;
  };
  var getAll$2 = () => storageCacher.getAll();
  var Storage = { get: get$1, set, remove: remove$1, setPrefix, getAll: getAll$2 };
  var JProtobuf = {};
  !(function(_) {
    var e = Math.min, a = Math.pow, d = Math.floor, c = String.fromCharCode;
    !(function(s, o, e2) {
      var n = (function i(e3) {
        var t = o[e3];
        return t || s[e3][0].call(t = o[e3] = { exports: {} }, i, t, t.exports), t.exports;
      })(e2[0]);
      JProtobuf = n, "function" == typeof define && define.amd && define(["long"], function(e3) {
        return e3 && e3.isLong && (n.util.Long = e3, n.configure()), n;
      }), "object" == typeof module && module && module.exports && (module.exports = n);
    })({ 1: [function(e2, t, s) {
      t.exports = function(e3, t2) {
        for (var i = Array(arguments.length - 1), n = 0, a2 = 2, d2 = true; a2 < arguments.length; ) i[n++] = arguments[a2++];
        return new Promise(function(s2, o) {
          i[n] = function(e4) {
            if (d2) if (d2 = false, e4) o(e4);
            else {
              for (var t3 = Array(arguments.length - 1), i2 = 0; i2 < t3.length; ) t3[i2++] = arguments[i2];
              s2.apply(null, t3);
            }
          };
          try {
            e3.apply(t2 || null, i);
          } catch (e4) {
            d2 && (d2 = false, o(e4));
          }
        });
      };
    }, {}], 2: [function(e2, t, s) {
      s.length = function(e3) {
        var t2 = e3.length;
        if (!t2) return 0;
        for (var s2 = 0; 1 < --t2 % 4 && "=" == (e3[0 | t2] || ""); ) ++s2;
        return Math.ceil(3 * e3.length) / 4 - s2;
      };
      for (var d2 = Array(64), o = Array(123), n = 0; 64 > n; ) o[d2[n] = 26 > n ? n + 65 : 52 > n ? n + 71 : 62 > n ? n - 4 : 43 | n - 59] = n++;
      s.encode = function(a2, t2, m) {
        for (var n2 = null, p = [], s2 = 0, l = 0, E, g; t2 < m; ) g = a2[t2++], 0 === l ? (p[s2++] = d2[g >> 2], E = (3 & g) << 4, l = 1) : 1 === l ? (p[s2++] = d2[E | g >> 4], E = (15 & g) << 2, l = 2) : 2 === l ? (p[s2++] = d2[E | g >> 6], p[s2++] = d2[63 & g], l = 0) : void 0, 8191 < s2 && ((n2 = n2 || []).push(c.apply(String, p)), s2 = 0);
        return l && (p[s2++] = d2[E], p[s2++] = 61, 1 === l && (p[s2++] = 61)), n2 ? (s2 && n2.push(c.apply(String, p.slice(0, s2))), n2.join("")) : c.apply(String, p.slice(0, s2));
      };
      var i = "invalid encoding";
      s.decode = function(a2, t2, i2) {
        for (var d3 = i2, e3 = 0, c2 = 0, m, p; c2 < a2.length && (p = a2.charCodeAt(c2++), !(61 == p && 1 < e3)); ) {
          if ((p = o[p]) === _) throw Error("invalid encoding");
          0 === e3 ? (m = p, e3 = 1) : 1 === e3 ? (t2[i2++] = m << 2 | (48 & p) >> 4, m = p, e3 = 2) : 2 === e3 ? (t2[i2++] = (15 & m) << 4 | (60 & p) >> 2, m = p, e3 = 3) : 3 === e3 ? (t2[i2++] = (3 & m) << 6 | p, e3 = 0) : void 0;
        }
        if (1 === e3) throw Error("invalid encoding");
        return i2 - d3;
      }, s.test = function(e3) {
        return /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(e3);
      };
    }, {}], 3: [function(e2, t, s) {
      function o(e3, s2) {
        function c2(p) {
          if ("string" != typeof p) {
            var l = m();
            if (o.verbose && void 0, l = "return " + l, p) {
              for (var E = Object.keys(p), n = Array(E.length + 1), r = Array(E.length), e4 = 0; e4 < E.length; ) n[e4] = E[e4], r[e4] = p[E[e4++]];
              return n[e4] = l, Function.apply(null, n).apply(null, r);
            }
            return Function(l)();
          }
          for (var g = Array(arguments.length - 1), T = 0; T < g.length; ) g[T] = arguments[++T];
          if (T = 0, p = p.replace(/%([%dfijs])/g, function(e5, t2) {
            var s3 = g[T++];
            return "d" === t2 || "f" === t2 ? "" + +("" + s3) : "i" === t2 ? "" + d(s3) : "j" === t2 ? JSON.stringify(s3) : "s" === t2 ? "" + s3 : "%";
          }), T !== g.length) throw Error("parameter count mismatch");
          return a2.push(p), c2;
        }
        function m(n) {
          return "function " + (n || s2 || "") + "(" + (e3 && e3.join(",") || "") + "){\n  " + a2.join("\n  ") + "\n}";
        }
        "string" == typeof e3 && (s2 = e3, e3 = _);
        var a2 = [];
        return c2.toString = m, c2;
      }
      (t.exports = o).verbose = false;
    }, {}], 4: [function(e2, t, s) {
      function n() {
        this.i = {};
      }
      (t.exports = n).prototype.on = function(e3, t2, s2) {
        return (this.i[e3] || (this.i[e3] = [])).push({ fn: t2, ctx: s2 || this }), this;
      }, n.prototype.off = function(e3, t2) {
        if (e3 === _) this.i = {};
        else if (t2 === _) this.i[e3] = [];
        else for (var s2 = this.i[e3], n2 = 0; n2 < s2.length; ) s2[n2].fn === t2 ? s2.splice(n2, 1) : ++n2;
        return this;
      }, n.prototype.emit = function(e3) {
        var t2 = this.i[e3];
        if (t2) {
          for (var s2 = [], n2 = 1; n2 < arguments.length; ) s2.push(arguments[n2++]);
          for (n2 = 0; n2 < t2.length; ) t2[n2].fn.apply(t2[n2++].ctx, s2);
        }
        return this;
      };
    }, {}], 5: [function(e2, t, i) {
      function a2(o, n, c2) {
        return n = "function" == typeof n ? (c2 = n, {}) : n || {}, c2 ? !n.xhr && s && s.readFile ? s.readFile(o, function(e3, t2) {
          return e3 && "undefined" != typeof XMLHttpRequest ? a2.xhr(o, n, c2) : e3 ? c2(e3) : c2(null, n.binary ? t2 : t2.toString("utf8"));
        }) : a2.xhr(o, n, c2) : d2(a2, this, o, n);
      }
      t.exports = a2;
      var d2 = e2(1), s = e2(7)("fs");
      a2.xhr = function(s2, o, n) {
        var r = new XMLHttpRequest();
        r.onreadystatechange = function() {
          if (4 !== r.readyState) return _;
          if (0 !== r.status && 200 !== r.status) return n(Error("status " + r.status));
          if (o.binary) {
            if (!(e3 = r.response)) for (var e3 = [], s3 = 0; s3 < r.responseText.length; ++s3) e3.push(255 & r.responseText.charCodeAt(s3));
            return n(null, "undefined" == typeof Uint8Array ? e3 : new Uint8Array(e3));
          }
          return n(null, r.responseText);
        }, o.binary && ("overrideMimeType" in r && r.overrideMimeType("text/plain; charset=x-user-defined"), r.responseType = "arraybuffer"), r.open("GET", s2), r.send();
      };
    }, { 1: 1, 7: 7 }], 6: [function(e2, t, s) {
      function n(_2) {
        var C = Math.LN2, S = Math.log;
        function O(s3, o2, c2, n3) {
          var r2 = Math.round, m2 = 0 > o2 ? 1 : 0;
          s3(0 === (o2 = m2 ? -o2 : o2) ? 0 < 1 / o2 ? 0 : 2147483648 : isNaN(o2) ? 2143289344 : 34028234663852886e22 < o2 ? (2139095040 | m2 << 31) >>> 0 : 11754943508222875e-54 > o2 ? (m2 << 31 | r2(o2 / 1401298464324817e-60)) >>> 0 : (m2 << 31 | 127 + (s3 = d(S(o2) / C)) << 23 | 8388607 & r2(8388608 * (o2 * a(2, -s3)))) >>> 0, c2, n3);
        }
        function t2(e4, s3, o2) {
          return e4 = e4(s3, o2), s3 = 2 * (e4 >> 31) + 1, o2 = 255 & e4 >>> 23, e4 &= 8388607, 255 == o2 ? e4 ? NaN : 1 / 0 * s3 : 0 == o2 ? 1401298464324817e-60 * s3 * e4 : s3 * a(2, o2 - 150) * (8388608 + e4);
        }
        function n2(e4, t3, s3) {
          y[0] = e4, t3[s3] = A[0], t3[s3 + 1] = A[1], t3[s3 + 2] = A[2], t3[s3 + 3] = A[3];
        }
        function i(e4, t3, s3) {
          y[0] = e4, t3[s3] = A[3], t3[s3 + 1] = A[2], t3[s3 + 2] = A[1], t3[s3 + 3] = A[0];
        }
        function e3(e4, t3) {
          return A[0] = e4[t3], A[1] = e4[t3 + 1], A[2] = e4[t3 + 2], A[3] = e4[t3 + 3], y[0];
        }
        function s2(e4, t3) {
          return A[3] = e4[t3], A[2] = e4[t3 + 1], A[1] = e4[t3 + 2], A[0] = e4[t3 + 3], y[0];
        }
        function o(c2, t3, i2, n3, m2, e4) {
          var s3 = 0 > n3 ? 1 : 0, p2;
          0 === (n3 = s3 ? -n3 : n3) ? (c2(0, m2, e4 + t3), c2(0 < 1 / n3 ? 0 : 2147483648, m2, e4 + i2)) : isNaN(n3) ? (c2(0, m2, e4 + t3), c2(2146959360, m2, e4 + i2)) : 17976931348623157e292 < n3 ? (c2(0, m2, e4 + t3), c2((2146435072 | s3 << 31) >>> 0, m2, e4 + i2)) : 22250738585072014e-324 > n3 ? (c2((p2 = n3 / 5e-324) >>> 0, m2, e4 + t3), c2((s3 << 31 | p2 / 4294967296) >>> 0, m2, e4 + i2)) : (c2(4503599627370496 * (p2 = n3 * a(2, -(n3 = 1024 === (n3 = d(S(n3) / C)) ? 1023 : n3))) >>> 0, m2, e4 + t3), c2((s3 << 31 | n3 + 1023 << 20 | 1048575 & 1048576 * p2) >>> 0, m2, e4 + i2));
        }
        function r(s3, o2, d2, c2, m2) {
          return o2 = s3(c2, m2 + o2), s3 = s3(c2, m2 + d2), c2 = 2 * (s3 >> 31) + 1, m2 = 2047 & s3 >>> 20, d2 = 4294967296 * (1048575 & s3) + o2, 2047 == m2 ? d2 ? NaN : 1 / 0 * c2 : 0 == m2 ? 5e-324 * c2 * d2 : c2 * a(2, m2 - 1075) * (d2 + 4503599627370496);
        }
        function l(e4, t3, s3) {
          N[0] = e4, t3[s3] = M[0], t3[s3 + 1] = M[1], t3[s3 + 2] = M[2], t3[s3 + 3] = M[3], t3[s3 + 4] = M[4], t3[s3 + 5] = M[5], t3[s3 + 6] = M[6], t3[s3 + 7] = M[7];
        }
        function p(e4, t3, s3) {
          N[0] = e4, t3[s3] = M[7], t3[s3 + 1] = M[6], t3[s3 + 2] = M[5], t3[s3 + 3] = M[4], t3[s3 + 4] = M[3], t3[s3 + 5] = M[2], t3[s3 + 6] = M[1], t3[s3 + 7] = M[0];
        }
        function I(e4, t3) {
          return M[0] = e4[t3], M[1] = e4[t3 + 1], M[2] = e4[t3 + 2], M[3] = e4[t3 + 3], M[4] = e4[t3 + 4], M[5] = e4[t3 + 5], M[6] = e4[t3 + 6], M[7] = e4[t3 + 7], N[0];
        }
        function R(e4, t3) {
          return M[7] = e4[t3], M[6] = e4[t3 + 1], M[5] = e4[t3 + 2], M[4] = e4[t3 + 3], M[3] = e4[t3 + 4], M[2] = e4[t3 + 5], M[1] = e4[t3 + 6], M[0] = e4[t3 + 7], N[0];
        }
        var y, A, N, M, v;
        return "undefined" == typeof Float32Array ? (_2.writeFloatLE = O.bind(null, E), _2.writeFloatBE = O.bind(null, T), _2.readFloatLE = t2.bind(null, m), _2.readFloatBE = t2.bind(null, g)) : (y = new Float32Array([-0]), A = new Uint8Array(y.buffer), v = 128 === A[3], _2.writeFloatLE = v ? n2 : i, _2.writeFloatBE = v ? i : n2, _2.readFloatLE = v ? e3 : s2, _2.readFloatBE = v ? s2 : e3), "undefined" == typeof Float64Array ? (_2.writeDoubleLE = o.bind(null, E, 0, 4), _2.writeDoubleBE = o.bind(null, T, 4, 0), _2.readDoubleLE = r.bind(null, m, 0, 4), _2.readDoubleBE = r.bind(null, g, 4, 0)) : (N = new Float64Array([-0]), M = new Uint8Array(N.buffer), v = 128 === M[7], _2.writeDoubleLE = v ? l : p, _2.writeDoubleBE = v ? p : l, _2.readDoubleLE = v ? I : R, _2.readDoubleBE = v ? R : I), _2;
      }
      function E(e3, t2, s2) {
        t2[s2] = 255 & e3, t2[s2 + 1] = 255 & e3 >>> 8, t2[s2 + 2] = 255 & e3 >>> 16, t2[s2 + 3] = e3 >>> 24;
      }
      function T(e3, t2, s2) {
        t2[s2] = e3 >>> 24, t2[s2 + 1] = 255 & e3 >>> 16, t2[s2 + 2] = 255 & e3 >>> 8, t2[s2 + 3] = 255 & e3;
      }
      function m(e3, t2) {
        return (e3[t2] | e3[t2 + 1] << 8 | e3[t2 + 2] << 16 | e3[t2 + 3] << 24) >>> 0;
      }
      function g(e3, t2) {
        return (e3[t2] << 24 | e3[t2 + 1] << 16 | e3[t2 + 2] << 8 | e3[t2 + 3]) >>> 0;
      }
      t.exports = n(n);
    }, {}], 7: [function(e2, t, s) {
      function n(e3) {
        try {
          var t2 = new Function("require")(e3);
          if (t2 && (t2.length || Object.keys(t2).length)) return t2;
        } catch (e4) {
        }
        return null;
      }
      t.exports = n;
    }, {}], 8: [function(s, t, o) {
      var a2 = o.isAbsolute = function(e3) {
        return /^(?:\/|\w+:)/.test(e3);
      }, e2 = o.normalize = function(e3) {
        var s2 = (e3 = e3.replace(/\\/g, "/").replace(/\/{2,}/g, "/")).split("/"), o2 = a2(e3), e3 = "";
        o2 && (e3 = s2.shift() + "/");
        for (var n = 0; n < s2.length; ) ".." === s2[n] ? 0 < n && ".." !== s2[n - 1] ? s2.splice(--n, 2) : o2 ? s2.splice(n, 1) : ++n : "." === s2[n] ? s2.splice(n, 1) : ++n;
        return e3 + s2.join("/");
      };
      o.resolve = function(s2, o2, r) {
        return r || (o2 = e2(o2)), !a2(o2) && (s2 = (s2 = r ? s2 : e2(s2)).replace(/(?:\/|^)[^/]+$/, "")).length ? e2(s2 + "/" + o2) : o2;
      };
    }, {}], 9: [function(e2, t, s) {
      t.exports = function(a2, i, n) {
        var d2 = n || 8192, r = d2 >>> 1, e3 = null, c2 = d2;
        return function(n2) {
          return 1 > n2 || r < n2 ? a2(n2) : (d2 < c2 + n2 && (e3 = a2(d2), c2 = 0), n2 = i.call(e3, c2, c2 += n2), 7 & c2 && (c2 = 1 + (7 | c2)), n2);
        };
      };
    }, {}], 10: [function(e2, t, s) {
      s.length = function(e3) {
        for (var t2 = 0, s2 = 0, o; s2 < e3.length; ++s2) 128 > (o = e3.charCodeAt(s2)) ? t2 += 1 : 2048 > o ? t2 += 2 : 55296 == (64512 & o) && 56320 == (64512 & e3.charCodeAt(s2 + 1)) ? (++s2, t2 += 4) : t2 += 3;
        return t2;
      }, s.read = function(a2, t2, d2) {
        if (1 > d2 - t2) return "";
        for (var n = null, m = [], s2 = 0, p; t2 < d2; ) 128 > (p = a2[t2++]) ? m[s2++] = p : 191 < p && 224 > p ? m[s2++] = (31 & p) << 6 | 63 & a2[t2++] : 239 < p && 365 > p ? (p = ((7 & p) << 18 | (63 & a2[t2++]) << 12 | (63 & a2[t2++]) << 6 | 63 & a2[t2++]) - 65536, m[s2++] = 55296 + (p >> 10), m[s2++] = 56320 + (1023 & p)) : m[s2++] = (15 & p) << 12 | (63 & a2[t2++]) << 6 | 63 & a2[t2++], 8191 < s2 && ((n = n || []).push(c.apply(String, m)), s2 = 0);
        return n ? (s2 && n.push(c.apply(String, m.slice(0, s2))), n.join("")) : c.apply(String, m.slice(0, s2));
      }, s.write = function(a2, t2, i) {
        for (var d2 = i, s2 = 0, c2, m; s2 < a2.length; ++s2) 128 > (c2 = a2.charCodeAt(s2)) ? t2[i++] = c2 : (2048 > c2 ? t2[i++] = 192 | c2 >> 6 : (55296 == (64512 & c2) && 56320 == (64512 & (m = a2.charCodeAt(s2 + 1))) ? (++s2, t2[i++] = 240 | (c2 = 65536 + ((1023 & c2) << 10) + (1023 & m)) >> 18, t2[i++] = 128 | 63 & c2 >> 12) : t2[i++] = 224 | c2 >> 12, t2[i++] = 128 | 63 & c2 >> 6), t2[i++] = 128 | 63 & c2);
        return i - d2;
      };
    }, {}], 11: [function(s, t, o) {
      function n(s2, o2) {
        e2.test(s2) || (s2 = "google/protobuf/" + s2 + ".proto", o2 = { nested: { google: { nested: { protobuf: { nested: o2 } } } } }), n[s2] = o2;
      }
      t.exports = n;
      var e2 = /\/|\./;
      n("any", { Any: { fields: { type_url: { type: "string", id: 1 }, value: { type: "bytes", id: 2 } } } }), n("duration", { Duration: t = { fields: { seconds: { type: "int64", id: 1 }, nanos: { type: "int32", id: 2 } } } }), n("timestamp", { Timestamp: t }), n("empty", { Empty: { fields: {} } }), n("struct", { Struct: { fields: { fields: { keyType: "string", type: "Value", id: 1 } } }, Value: { oneofs: { kind: { oneof: ["nullValue", "numberValue", "stringValue", "boolValue", "structValue", "listValue"] } }, fields: { nullValue: { type: "NullValue", id: 1 }, numberValue: { type: "double", id: 2 }, stringValue: { type: "string", id: 3 }, boolValue: { type: "bool", id: 4 }, structValue: { type: "Struct", id: 5 }, listValue: { type: "ListValue", id: 6 } } }, NullValue: { values: { NULL_VALUE: 0 } }, ListValue: { fields: { values: { rule: "repeated", type: "Value", id: 1 } } } }), n("wrappers", { DoubleValue: { fields: { value: { type: "double", id: 1 } } }, FloatValue: { fields: { value: { type: "float", id: 1 } } }, Int64Value: { fields: { value: { type: "int64", id: 1 } } }, UInt64Value: { fields: { value: { type: "uint64", id: 1 } } }, Int32Value: { fields: { value: { type: "int32", id: 1 } } }, UInt32Value: { fields: { value: { type: "uint32", id: 1 } } }, BoolValue: { fields: { value: { type: "bool", id: 1 } } }, StringValue: { fields: { value: { type: "string", id: 1 } } }, BytesValue: { fields: { value: { type: "bytes", id: 1 } } } }), n("field_mask", { FieldMask: { fields: { paths: { rule: "repeated", type: "string", id: 1 } } } }), n.get = function(e3) {
        return n[e3] || null;
      };
    }, {}], 12: [function(e2, t, s) {
      function a2(a3, t2, i, n) {
        var r2 = false;
        if (!t2.resolvedType) {
          var d2 = false;
          switch (t2.type) {
            case "double":
            case "float":
              a3("m%s=Number(d%s)", n, n);
              break;
            case "uint32":
            case "fixed32":
              a3("m%s=d%s>>>0", n, n);
              break;
            case "int32":
            case "sint32":
            case "sfixed32":
              a3("m%s=d%s|0", n, n);
              break;
            case "uint64":
              d2 = true;
            case "int64":
            case "sint64":
            case "fixed64":
            case "sfixed64":
              a3("if(util.Long)")("(m%s=util.Long.fromValue(d%s)).unsigned=%j", n, n, d2)('else if(typeof d%s==="string")', n)("m%s=parseInt(d%s,10)", n, n)('else if(typeof d%s==="number")', n)("m%s=d%s", n, n)('else if(typeof d%s==="object")', n)("m%s=new util.LongBits(d%s.low>>>0,d%s.high>>>0).toNumber(%s)", n, n, n, d2 ? "true" : "");
              break;
            case "bytes":
              a3('if(typeof d%s==="string")', n)("util.base64.decode(d%s,m%s=util.newBuffer(util.base64.length(d%s)),0)", n, n, n)("else if(d%s.length >= 0)", n)("m%s=d%s", n, n);
              break;
            case "string":
              a3("m%s=String(d%s)", n, n);
              break;
            case "bool":
              a3("m%s=Boolean(d%s)", n, n);
          }
        } else if (t2.resolvedType instanceof m) {
          a3("switch(d%s){", n);
          for (var c2 = t2.resolvedType.values, s2 = Object.keys(c2), o = 0; o < s2.length; ++o) c2[s2[o]] !== t2.typeDefault || r2 || (a3("default:")('if(typeof(d%s)==="number"){m%s=d%s;break}', n, n, n), t2.repeated || a3("break"), r2 = true), a3("case%j:", s2[o])("case %i:", c2[s2[o]])("m%s=%j", n, c2[s2[o]])("break");
          a3("}");
        } else a3('if(typeof d%s!=="object")', n)("throw TypeError(%j)", t2.fullName + ": object expected")("m%s=types[%i].fromObject(d%s)", n, i, n);
        return a3;
      }
      function r(s2, t2, o, n) {
        if (t2.resolvedType) t2.resolvedType instanceof m ? s2("d%s=o.enums===String?(types[%i].values[m%s]===undefined?m%s:types[%i].values[m%s]):m%s", n, o, n, n, o, n, n) : s2("d%s=types[%i].toObject(m%s,o)", n, o, n);
        else {
          var i = false;
          switch (t2.type) {
            case "double":
            case "float":
              s2("d%s=o.json&&!isFinite(m%s)?String(m%s):m%s", n, n, n, n);
              break;
            case "uint64":
              i = true;
            case "int64":
            case "sint64":
            case "fixed64":
            case "sfixed64":
              s2('if(typeof m%s==="number")', n)("d%s=o.longs===String?String(m%s):m%s", n, n, n)("else")("d%s=o.longs===String?util.Long.prototype.toString.call(m%s):o.longs===Number?new util.LongBits(m%s.low>>>0,m%s.high>>>0).toNumber(%s):m%s", n, n, n, n, i ? "true" : "", n);
              break;
            case "bytes":
              s2("d%s=o.bytes===String?util.base64.encode(m%s,0,m%s.length):o.bytes===Array?Array.prototype.slice.call(m%s):m%s", n, n, n, n, n);
              break;
            default:
              s2("d%s=m%s", n, n);
          }
        }
        return s2;
      }
      var m = e2(15), p = e2(37);
      s.fromObject = function(o) {
        var t2 = o.fieldsArray, i = p.codegen(["d"], o.name + "$fromObject")("if(d instanceof this.ctor)")("return d");
        if (!t2.length) return i("return new this.ctor");
        i("var m=new this.ctor");
        for (var n = 0; n < t2.length; ++n) {
          var d2 = t2[n].resolve(), c2 = p.safeProp(d2.name);
          d2.map ? (i("if(d%s){", c2)('if(typeof d%s!=="object")', c2)("throw TypeError(%j)", d2.fullName + ": object expected")("m%s={}", c2)("for(var ks=Object.keys(d%s),i=0;i<ks.length;++i){", c2), a2(i, d2, n, c2 + "[ks[i]]")("}")("}")) : d2.repeated ? (i("if(d%s){", c2)("if(!Array.isArray(d%s))", c2)("throw TypeError(%j)", d2.fullName + ": array expected")("m%s=[]", c2)("for(var i=0;i<d%s.length;++i){", c2), a2(i, d2, n, c2 + "[i]")("}")("}")) : (d2.resolvedType instanceof m || i("if(d%s!=null){", c2), a2(i, d2, n, c2), d2.resolvedType instanceof m || i("}"));
        }
        return i("return m");
      }, s.toObject = function(d2) {
        var t2 = d2.fieldsArray.slice().sort(p.compareFieldsById);
        if (!t2.length) return p.codegen()("return {}");
        for (var i = p.codegen(["m", "o"], d2.name + "$toObject")("if(!o)")("o={}")("var d={}"), n = [], l = [], e3 = [], s2 = 0; s2 < t2.length; ++s2) t2[s2].partOf || (t2[s2].resolve().repeated ? n : t2[s2].map ? l : e3).push(t2[s2]);
        if (n.length) {
          for (i("if(o.arrays||o.defaults){"), s2 = 0; s2 < n.length; ++s2) i("d%s=[]", p.safeProp(n[s2].name));
          i("}");
        }
        if (l.length) {
          for (i("if(o.objects||o.defaults){"), s2 = 0; s2 < l.length; ++s2) i("d%s={}", p.safeProp(l[s2].name));
          i("}");
        }
        if (e3.length) {
          for (i("if(o.defaults){"), s2 = 0; s2 < e3.length; ++s2) {
            var E = e3[s2], g = p.safeProp(E.name), T;
            E.resolvedType instanceof m ? i("d%s=o.enums===String?%j:%j", g, E.resolvedType.valuesById[E.typeDefault], E.typeDefault) : E.long ? i("if(util.Long){")("var n=new util.Long(%i,%i,%j)", E.typeDefault.low, E.typeDefault.high, E.typeDefault.unsigned)("d%s=o.longs===String?n.toString():o.longs===Number?n.toNumber():n", g)("}else")("d%s=o.longs===String?%j:%i", g, E.typeDefault.toString(), E.typeDefault.toNumber()) : E.bytes ? (T = "[" + Array.prototype.slice.call(E.typeDefault).join(",") + "]", i("if(o.bytes===String)d%s=%j", g, c.apply(String, E.typeDefault))("else{")("d%s=%s", g, T)("if(o.bytes!==Array)d%s=util.newBuffer(d%s)", g, g)("}")) : i("d%s=%j", g, E.typeDefault);
          }
          i("}");
        }
        for (var y = false, s2 = 0; s2 < t2.length; ++s2) {
          var E = t2[s2], _2 = d2.e.indexOf(E), g = p.safeProp(E.name);
          E.map ? (y || (y = true, i("var ks2")), i("if(m%s&&(ks2=Object.keys(m%s)).length){", g, g)("d%s={}", g)("for(var j=0;j<ks2.length;++j){"), r(i, E, _2, g + "[ks2[j]]")("}")) : E.repeated ? (i("if(m%s&&m%s.length){", g, g)("d%s=[]", g)("for(var j=0;j<m%s.length;++j){", g), r(i, E, _2, g + "[j]")("}")) : (i("if(m%s!=null&&m.hasOwnProperty(%j)){", g, E.name), r(i, E, _2, g), E.partOf && i("if(o.oneofs)")("d%s=%j", p.safeProp(E.partOf.name), E.name)), i("}");
        }
        return i("return d");
      };
    }, { 15: 15, 37: 37 }], 13: [function(e2, t, s) {
      t.exports = function(c2) {
        var t2 = d2.codegen(["r", "l"], c2.name + "$decode")("if(!(r instanceof Reader))")("r=Reader.create(r)")("var c=l===undefined?r.len:r.pos+l,m=new this.ctor" + (c2.fieldsArray.filter(function(e3) {
          return e3.map;
        }).length ? ",k,value" : ""))("while(r.pos<c){")("var t=r.uint32()");
        c2.group && t2("if((t&7)===4)")("break"), t2("switch(t>>>3){");
        for (var i = 0; i < c2.fieldsArray.length; ++i) {
          var m = c2.e[i].resolve(), p = m.resolvedType instanceof o ? "int32" : m.type, l = "m" + d2.safeProp(m.name);
          t2("case %i: {", m.id), m.map ? (t2("if(%s===util.emptyObject)", l)("%s={}", l)("var c2 = r.uint32()+r.pos"), a2.defaults[m.keyType] === _ ? t2("k=null") : t2("k=%j", a2.defaults[m.keyType]), a2.defaults[p] === _ ? t2("value=null") : t2("value=%j", a2.defaults[p]), t2("while(r.pos<c2){")("var tag2=r.uint32()")("switch(tag2>>>3){")("case 1: k=r.%s(); break", m.keyType)("case 2:"), a2.basic[p] === _ ? t2("value=types[%i].decode(r,r.uint32())", i) : t2("value=r.%s()", p), t2("break")("default:")("r.skipType(tag2&7)")("break")("}")("}"), a2.long[m.keyType] === _ ? t2("%s[k]=value", l) : t2('%s[typeof k==="object"?util.longToHash(k):k]=value', l)) : m.repeated ? (t2("if(!(%s&&%s.length))", l, l)("%s=[]", l), a2.packed[p] !== _ && t2("if((t&7)===2){")("var c2=r.uint32()+r.pos")("while(r.pos<c2)")("%s.push(r.%s())", l, p)("}else"), a2.basic[p] === _ ? t2(m.resolvedType.group ? "%s.push(types[%i].decode(r))" : "%s.push(types[%i].decode(r,r.uint32()))", l, i) : t2("%s.push(r.%s())", l, p)) : a2.basic[p] === _ ? t2(m.resolvedType.group ? "%s=types[%i].decode(r)" : "%s=types[%i].decode(r,r.uint32())", l, i) : t2("%s=r.%s()", l, p), t2("break")("}");
        }
        for (t2("default:")("r.skipType(t&7)")("break")("}")("}"), i = 0; i < c2.e.length; ++i) {
          var E = c2.e[i];
          E.required && t2("if(!m.hasOwnProperty(%j))", E.name)("throw util.ProtocolError(%j,{instance:m})", "missing required '" + E.name + "'");
        }
        return t2("return m");
      };
      var o = e2(15), a2 = e2(36), d2 = e2(37);
    }, { 15: 15, 36: 36, 37: 37 }], 14: [function(e2, t, s) {
      function d2(e3, t2, s2, n) {
        t2.resolvedType.group ? e3("types[%i].encode(%s,w.uint32(%i)).uint32(%i)", s2, n, (3 | t2.id << 3) >>> 0, (4 | t2.id << 3) >>> 0) : e3("types[%i].encode(%s,w.uint32(%i).fork()).ldelim()", s2, n, (2 | t2.id << 3) >>> 0);
      }
      t.exports = function(c2) {
        for (var t2 = a2.codegen(["m", "w"], c2.name + "$encode")("if(!w)")("w=Writer.create()"), n = c2.fieldsArray.slice().sort(a2.compareFieldsById), r = 0, l; r < n.length; ++r) {
          var E = n[r].resolve(), g = c2.e.indexOf(E), T = E.resolvedType instanceof m ? "int32" : E.type, y = p.basic[T];
          l = "m" + a2.safeProp(E.name), E.map ? (t2("if(%s!=null&&Object.hasOwnProperty.call(m,%j)){", l, E.name)("for(var ks=Object.keys(%s),i=0;i<ks.length;++i){", l)("w.uint32(%i).fork().uint32(%i).%s(ks[i])", (2 | E.id << 3) >>> 0, 8 | p.mapKey[E.keyType], E.keyType), y === _ ? t2("types[%i].encode(%s[ks[i]],w.uint32(18).fork()).ldelim().ldelim()", g, l) : t2(".uint32(%i).%s(%s[ks[i]]).ldelim()", 16 | y, T, l), t2("}")("}")) : E.repeated ? (t2("if(%s!=null&&%s.length){", l, l), E.packed && p.packed[T] !== _ ? t2("w.uint32(%i).fork()", (2 | E.id << 3) >>> 0)("for(var i=0;i<%s.length;++i)", l)("w.%s(%s[i])", T, l)("w.ldelim()") : (t2("for(var i=0;i<%s.length;++i)", l), y === _ ? d2(t2, E, g, l + "[i]") : t2("w.uint32(%i).%s(%s[i])", (E.id << 3 | y) >>> 0, T, l)), t2("}")) : (E.optional && t2("if(%s!=null&&Object.hasOwnProperty.call(m,%j))", l, E.name), y === _ ? d2(t2, E, g, l) : t2("w.uint32(%i).%s(%s)", (E.id << 3 | y) >>> 0, T, l));
        }
        return t2("return w");
      };
      var m = e2(15), p = e2(36), a2 = e2(37);
    }, { 15: 15, 36: 36, 37: 37 }], 15: [function(o, t, i) {
      function n(d3, t2, i2, n2, r, e2) {
        if (a2.call(this, d3, i2), t2 && "object" != typeof t2) throw TypeError("values must be an object");
        if (this.valuesById = {}, this.values = Object.create(this.valuesById), this.comment = n2, this.comments = r || {}, this.valuesOptions = e2, this.reserved = _, t2) for (var s2 = Object.keys(t2), o2 = 0; o2 < s2.length; ++o2) "number" == typeof t2[s2[o2]] && (this.valuesById[this.values[s2[o2]] = t2[s2[o2]]] = s2[o2]);
      }
      t.exports = n;
      var a2 = o(24), s = (((n.prototype = Object.create(a2.prototype)).constructor = n).className = "Enum", o(23)), d2 = o(37);
      n.fromJSON = function(e2, s2) {
        return e2 = new n(e2, s2.values, s2.options, s2.comment, s2.comments), e2.reserved = s2.reserved, e2;
      }, n.prototype.toJSON = function(e2) {
        return e2 = !!e2 && !!e2.keepComments, d2.toObject(["options", this.options, "valuesOptions", this.valuesOptions, "values", this.values, "reserved", this.reserved && this.reserved.length ? this.reserved : _, "comment", e2 ? this.comment : _, "comments", e2 ? this.comments : _]);
      }, n.prototype.add = function(e2, t2, s2, n2) {
        if (!d2.isString(e2)) throw TypeError("name must be a string");
        if (!d2.isInteger(t2)) throw TypeError("id must be an integer");
        if (this.values[e2] !== _) throw Error("duplicate name '" + e2 + "' in " + this);
        if (this.isReservedId(t2)) throw Error("id " + t2 + " is reserved in " + this);
        if (this.isReservedName(e2)) throw Error("name '" + e2 + "' is reserved in " + this);
        if (this.valuesById[t2] !== _) {
          if (!this.options || !this.options.allow_alias) throw Error("duplicate id " + t2 + " in " + this);
          this.values[e2] = t2;
        } else this.valuesById[this.values[e2] = t2] = e2;
        return n2 && (this.valuesOptions === _ && (this.valuesOptions = {}), this.valuesOptions[e2] = n2 || null), this.comments[e2] = s2 || null, this;
      }, n.prototype.remove = function(e2) {
        if (!d2.isString(e2)) throw TypeError("name must be a string");
        var t2 = this.values[e2];
        if (null == t2) throw Error("name '" + e2 + "' does not exist in " + this);
        return delete this.valuesById[t2], delete this.values[e2], delete this.comments[e2], this.valuesOptions && delete this.valuesOptions[e2], this;
      }, n.prototype.isReservedId = function(e2) {
        return s.isReservedId(this.reserved, e2);
      }, n.prototype.isReservedName = function(e2) {
        return s.isReservedName(this.reserved, e2);
      };
    }, { 23: 23, 24: 24, 37: 37 }], 16: [function(s, t, i) {
      function d2(a2, t2, i2, n2, d3, E, u) {
        if (p.isObject(n2) ? (u = d3, E = n2, n2 = d3 = _) : p.isObject(d3) && (u = E, E = d3, d3 = _), c2.call(this, a2, E), !p.isInteger(t2) || 0 > t2) throw TypeError("id must be a non-negative integer");
        if (!p.isString(i2)) throw TypeError("type must be a string");
        if (n2 !== _ && !l.test(n2 = n2.toString().toLowerCase())) throw TypeError("rule must be a string rule");
        if (d3 !== _ && !p.isString(d3)) throw TypeError("extend must be a string");
        this.rule = (n2 = "proto3_optional" === n2 ? "optional" : n2) && "optional" !== n2 ? n2 : _, this.type = i2, this.id = t2, this.extend = d3 || _, this.required = "required" === n2, this.optional = !this.required, this.repeated = "repeated" === n2, this.map = false, this.message = null, this.partOf = null, this.typeDefault = null, this.defaultValue = null, this.long = !!p.Long && m.long[i2] !== _, this.bytes = "bytes" === i2, this.resolvedType = null, this.extensionField = null, this.declaringField = null, this.o = null, this.comment = u;
      }
      t.exports = d2;
      var c2 = s(24), n = (((d2.prototype = Object.create(c2.prototype)).constructor = d2).className = "Field", s(15)), m = s(36), p = s(37), l = /^required|optional|repeated$/, e2;
      d2.fromJSON = function(e3, t2) {
        return new d2(e3, t2.id, t2.type, t2.rule, t2.extend, t2.options, t2.comment);
      }, Object.defineProperty(d2.prototype, "packed", { get: function() {
        return null === this.o && (this.o = false !== this.getOption("packed")), this.o;
      } }), d2.prototype.setOption = function(e3, t2, s2) {
        return "packed" === e3 && (this.o = null), c2.prototype.setOption.call(this, e3, t2, s2);
      }, d2.prototype.toJSON = function(e3) {
        return e3 = !!e3 && !!e3.keepComments, p.toObject(["rule", "optional" !== this.rule && this.rule || _, "type", this.type, "id", this.id, "extend", this.extend, "options", this.options, "comment", e3 ? this.comment : _]);
      }, d2.prototype.resolve = function() {
        var s2;
        return this.resolved ? this : ((this.typeDefault = m.defaults[this.type]) === _ ? (this.resolvedType = (this.declaringField || this).parent.lookupTypeOrEnum(this.type), this.typeDefault = this.resolvedType instanceof e2 ? null : this.resolvedType.values[Object.keys(this.resolvedType.values)[0]]) : this.options && this.options.proto3_optional && (this.typeDefault = null), this.options && null != this.options.default && (this.typeDefault = this.options.default, this.resolvedType instanceof n && "string" == typeof this.typeDefault && (this.typeDefault = this.resolvedType.values[this.typeDefault])), this.options && (true !== this.options.packed && (this.options.packed === _ || !this.resolvedType || this.resolvedType instanceof n) || delete this.options.packed, Object.keys(this.options).length || (this.options = _)), this.long ? (this.typeDefault = p.Long.fromNumber(this.typeDefault, "u" == (this.type[0] || "")), Object.freeze && Object.freeze(this.typeDefault)) : this.bytes && "string" == typeof this.typeDefault && (p.base64.test(this.typeDefault) ? p.base64.decode(this.typeDefault, s2 = p.newBuffer(p.base64.length(this.typeDefault)), 0) : p.utf8.write(this.typeDefault, s2 = p.newBuffer(p.utf8.length(this.typeDefault)), 0), this.typeDefault = s2), this.defaultValue = this.map ? p.emptyObject : this.repeated ? p.emptyArray : this.typeDefault, this.parent instanceof e2 && (this.parent.ctor.prototype[this.name] = this.defaultValue), c2.prototype.resolve.call(this));
      }, d2.d = function(o, n2, a2, e3) {
        return "function" == typeof n2 ? n2 = p.decorateType(n2).name : n2 && "object" == typeof n2 && (n2 = p.decorateEnum(n2).name), function(s2, t2) {
          p.decorateType(s2.constructor).add(new d2(t2, o, n2, a2, { default: e3 }));
        };
      }, d2.u = function(n2) {
        e2 = n2;
      };
    }, { 15: 15, 24: 24, 36: 36, 37: 37 }], 17: [function(e2, t, s) {
      var o = t.exports = e2(18);
      o.build = "light", o.load = function(e3, t2, s2) {
        return (t2 = "function" == typeof t2 ? (s2 = t2, new o.Root()) : t2 || new o.Root()).load(e3, s2);
      }, o.loadSync = function(e3, t2) {
        return (t2 = t2 || new o.Root()).loadSync(e3);
      }, o.encoder = e2(14), o.decoder = e2(13), o.verifier = e2(40), o.converter = e2(12), o.ReflectionObject = e2(24), o.Namespace = e2(23), o.Root = e2(29), o.Enum = e2(15), o.Type = e2(35), o.Field = e2(16), o.OneOf = e2(25), o.MapField = e2(20), o.Service = e2(33), o.Method = e2(22), o.Message = e2(21), o.wrappers = e2(41), o.types = e2(36), o.util = e2(37), o.ReflectionObject.u(o.Root), o.Namespace.u(o.Type, o.Service, o.Enum), o.Root.u(o.Type), o.Field.u(o.Type);
    }, { 12: 12, 13: 13, 14: 14, 15: 15, 16: 16, 18: 18, 20: 20, 21: 21, 22: 22, 23: 23, 24: 24, 25: 25, 29: 29, 33: 33, 35: 35, 36: 36, 37: 37, 40: 40, 41: 41 }], 18: [function(s, t, o) {
      function n() {
        e2.util.u(), e2.Writer.u(e2.BufferWriter), e2.Reader.u(e2.BufferReader);
      }
      var e2 = o;
      e2.build = "minimal", e2.Writer = s(42), e2.BufferWriter = s(43), e2.Reader = s(27), e2.BufferReader = s(28), e2.util = s(39), e2.rpc = s(31), e2.roots = s(30), e2.configure = n, n();
    }, { 27: 27, 28: 28, 30: 30, 31: 31, 39: 39, 42: 42, 43: 43 }], 19: [function(e2, t, s) {
      t = t.exports = e2(17), t.build = "full", t.tokenize = e2(34), t.parse = e2(26), t.common = e2(11), t.Root.u(t.Type, t.parse, t.common);
    }, { 11: 11, 17: 17, 26: 26, 34: 34 }], 20: [function(e2, t, i) {
      function a2(a3, t2, i2, n2, r, e3) {
        if (d2.call(this, a3, t2, n2, _, _, r, e3), !o.isString(i2)) throw TypeError("keyType must be a string");
        this.keyType = i2, this.resolvedKeyType = null, this.map = true;
      }
      t.exports = a2;
      var d2 = e2(16), n = (((a2.prototype = Object.create(d2.prototype)).constructor = a2).className = "MapField", e2(36)), o = e2(37);
      a2.fromJSON = function(e3, t2) {
        return new a2(e3, t2.id, t2.keyType, t2.type, t2.options, t2.comment);
      }, a2.prototype.toJSON = function(e3) {
        return e3 = !!e3 && !!e3.keepComments, o.toObject(["keyType", this.keyType, "type", this.type, "id", this.id, "extend", this.extend, "options", this.options, "comment", e3 ? this.comment : _]);
      }, a2.prototype.resolve = function() {
        if (this.resolved) return this;
        if (n.mapKey[this.keyType] === _) throw Error("invalid key type: " + this.keyType);
        return d2.prototype.resolve.call(this);
      }, a2.d = function(s, n2, r) {
        return "function" == typeof r ? r = o.decorateType(r).name : r && "object" == typeof r && (r = o.decorateEnum(r).name), function(e3, t2) {
          o.decorateType(e3.constructor).add(new a2(t2, s, n2, r));
        };
      };
    }, { 16: 16, 36: 36, 37: 37 }], 21: [function(s, t, o) {
      function n(e3) {
        if (e3) for (var t2 = Object.keys(e3), s2 = 0; s2 < t2.length; ++s2) this[t2[s2]] = e3[t2[s2]];
      }
      t.exports = n;
      var e2 = s(39);
      n.create = function(e3) {
        return this.$type.create(e3);
      }, n.encode = function(e3, t2) {
        return this.$type.encode(e3, t2);
      }, n.encodeDelimited = function(e3, t2) {
        return this.$type.encodeDelimited(e3, t2);
      }, n.decode = function(e3) {
        return this.$type.decode(e3);
      }, n.decodeDelimited = function(e3) {
        return this.$type.decodeDelimited(e3);
      }, n.verify = function(e3) {
        return this.$type.verify(e3);
      }, n.fromObject = function(e3) {
        return this.$type.fromObject(e3);
      }, n.toObject = function(e3, t2) {
        return this.$type.toObject(e3, t2);
      }, n.prototype.toJSON = function() {
        return this.$type.toObject(this, e2.toJSONOptions);
      };
    }, { 39: 39 }], 22: [function(e2, t, s) {
      function n(a2, t2, i, n2, r, m, p, l, E) {
        if (c2.isObject(r) ? (p = r, r = m = _) : c2.isObject(m) && (p = m, m = _), t2 !== _ && !c2.isString(t2)) throw TypeError("type must be a string");
        if (!c2.isString(i)) throw TypeError("requestType must be a string");
        if (!c2.isString(n2)) throw TypeError("responseType must be a string");
        d2.call(this, a2, p), this.type = t2 || "rpc", this.requestType = i, this.requestStream = !!r || _, this.responseType = n2, this.responseStream = !!m || _, this.resolvedRequestType = null, this.resolvedResponseType = null, this.comment = l, this.parsedOptions = E;
      }
      t.exports = n;
      var d2 = e2(24), c2 = (((n.prototype = Object.create(d2.prototype)).constructor = n).className = "Method", e2(37));
      n.fromJSON = function(e3, t2) {
        return new n(e3, t2.type, t2.requestType, t2.responseType, t2.requestStream, t2.responseStream, t2.options, t2.comment, t2.parsedOptions);
      }, n.prototype.toJSON = function(e3) {
        return e3 = !!e3 && !!e3.keepComments, c2.toObject(["type", "rpc" !== this.type && this.type || _, "requestType", this.requestType, "requestStream", this.requestStream, "responseType", this.responseType, "responseStream", this.responseStream, "options", this.options, "comment", e3 ? this.comment : _, "parsedOptions", this.parsedOptions]);
      }, n.prototype.resolve = function() {
        return this.resolved ? this : (this.resolvedRequestType = this.parent.lookupType(this.requestType), this.resolvedResponseType = this.parent.lookupType(this.responseType), d2.prototype.resolve.call(this));
      };
    }, { 24: 24, 37: 37 }], 23: [function(d2, t, i) {
      function n(e2, t2) {
        if (!e2 || !e2.length) return _;
        for (var s = {}, n2 = 0; n2 < e2.length; ++n2) s[e2[n2].name] = e2[n2].toJSON(t2);
        return s;
      }
      function a2(e2, t2) {
        m.call(this, e2, t2), this.nested = _, this.f = null;
      }
      function c2(e2) {
        return e2.f = null, e2;
      }
      t.exports = a2;
      var m = d2(24), p = (((a2.prototype = Object.create(m.prototype)).constructor = a2).className = "Namespace", d2(16)), l = d2(37), E = d2(25), u, g, T;
      a2.fromJSON = function(e2, t2) {
        return new a2(e2, t2.options).addJSON(t2.nested);
      }, a2.arrayToJSON = n, a2.isReservedId = function(e2, t2) {
        if (e2) {
          for (var s = 0; s < e2.length; ++s) if ("string" != typeof e2[s] && e2[s][0] <= t2 && e2[s][1] > t2) return true;
        }
        return false;
      }, a2.isReservedName = function(e2, t2) {
        if (e2) {
          for (var s = 0; s < e2.length; ++s) if (e2[s] === t2) return true;
        }
        return false;
      }, Object.defineProperty(a2.prototype, "nestedArray", { get: function() {
        return this.f || (this.f = l.toArray(this.nested));
      } }), a2.prototype.toJSON = function(e2) {
        return l.toObject(["options", this.options, "nested", n(this.nestedArray, e2)]);
      }, a2.prototype.addJSON = function(e2) {
        if (e2) for (var t2 = Object.keys(e2), n2 = 0, s; n2 < t2.length; ++n2) s = e2[t2[n2]], this.add((s.fields === _ ? s.values === _ ? s.methods === _ ? s.id === _ ? a2 : p : g : T : u).fromJSON(t2[n2], s));
        return this;
      }, a2.prototype.get = function(e2) {
        return this.nested && this.nested[e2] || null;
      }, a2.prototype.getEnum = function(e2) {
        if (this.nested && this.nested[e2] instanceof T) return this.nested[e2].values;
        throw Error("no such enum: " + e2);
      }, a2.prototype.add = function(e2) {
        if (!(e2 instanceof p && e2.extend !== _ || e2 instanceof u || e2 instanceof E || e2 instanceof T || e2 instanceof g || e2 instanceof a2)) throw TypeError("object must be a valid nested object");
        if (this.nested) {
          var t2 = this.get(e2.name);
          if (t2) {
            if (!(t2 instanceof a2 && e2 instanceof a2) || t2 instanceof u || t2 instanceof g) throw Error("duplicate name '" + e2.name + "' in " + this);
            for (var s = t2.nestedArray, n2 = 0; n2 < s.length; ++n2) e2.add(s[n2]);
            this.remove(t2), this.nested || (this.nested = {}), e2.setOptions(t2.options, true);
          }
        } else this.nested = {};
        return (this.nested[e2.name] = e2).onAdd(this), c2(this);
      }, a2.prototype.remove = function(e2) {
        if (!(e2 instanceof m)) throw TypeError("object must be a ReflectionObject");
        if (e2.parent !== this) throw Error(e2 + " is not a member of " + this);
        return delete this.nested[e2.name], Object.keys(this.nested).length || (this.nested = _), e2.onRemove(this), c2(this);
      }, a2.prototype.define = function(e2, s) {
        if (l.isString(e2)) e2 = e2.split(".");
        else if (!Array.isArray(e2)) throw TypeError("illegal path");
        if (e2 && e2.length && "" === e2[0]) throw Error("path must be relative");
        for (var o = this, i2; 0 < e2.length; ) if (i2 = e2.shift(), !(o.nested && o.nested[i2])) o.add(o = new a2(i2));
        else if (!((o = o.nested[i2]) instanceof a2)) throw Error("path conflicts with non-namespace objects");
        return s && o.addJSON(s), o;
      }, a2.prototype.resolveAll = function() {
        for (var e2 = this.nestedArray, t2 = 0; t2 < e2.length; ) e2[t2] instanceof a2 ? e2[t2++].resolveAll() : e2[t2++].resolve();
        return this.resolve();
      }, a2.prototype.lookup = function(s, o, d3) {
        if ("boolean" == typeof o ? (d3 = o, o = _) : o && !Array.isArray(o) && (o = [o]), l.isString(s) && s.length) {
          if ("." === s) return this.root;
          s = s.split(".");
        } else if (!s.length) return this;
        if ("" === s[0]) return this.root.lookup(s.slice(1), o);
        var c3 = this.get(s[0]);
        if (!c3) {
          for (var m2 = 0; m2 < this.nestedArray.length; ++m2) if (this.f[m2] instanceof a2 && (c3 = this.f[m2].lookup(s, o, true))) return c3;
        } else if (1 === s.length) {
          if (!o || ~o.indexOf(c3.constructor)) return c3;
        } else if (c3 instanceof a2 && (c3 = c3.lookup(s.slice(1), o, true))) return c3;
        return null === this.parent || d3 ? null : this.parent.lookup(s, o);
      }, a2.prototype.lookupType = function(e2) {
        var t2 = this.lookup(e2, [u]);
        if (t2) return t2;
        throw Error("no such type: " + e2);
      }, a2.prototype.lookupEnum = function(e2) {
        var t2 = this.lookup(e2, [T]);
        if (t2) return t2;
        throw Error("no such Enum '" + e2 + "' in " + this);
      }, a2.prototype.lookupTypeOrEnum = function(e2) {
        var t2 = this.lookup(e2, [u, T]);
        if (t2) return t2;
        throw Error("no such Type or Enum '" + e2 + "' in " + this);
      }, a2.prototype.lookupService = function(e2) {
        var t2 = this.lookup(e2, [g]);
        if (t2) return t2;
        throw Error("no such Service '" + e2 + "' in " + this);
      }, a2.u = function(e2, t2, s) {
        u = e2, g = t2, T = s;
      };
    }, { 16: 16, 24: 24, 25: 25, 37: 37 }], 24: [function(s, t, i) {
      function n(e3, t2) {
        if (!a2.isString(e3)) throw TypeError("name must be a string");
        if (t2 && !a2.isObject(t2)) throw TypeError("options must be an object");
        this.options = t2, this.parsedOptions = null, this.name = e3, this.parent = null, this.resolved = false, this.comment = null, this.filename = null;
      }
      (t.exports = n).className = "ReflectionObject";
      var a2 = s(37), e2;
      Object.defineProperties(n.prototype, { root: { get: function() {
        for (var e3 = this; null !== e3.parent; ) e3 = e3.parent;
        return e3;
      } }, fullName: { get: function() {
        for (var e3 = [this.name], t2 = this.parent; t2; ) e3.unshift(t2.name), t2 = t2.parent;
        return e3.join(".");
      } } }), n.prototype.toJSON = function() {
        throw Error();
      }, n.prototype.onAdd = function(n2) {
        this.parent && this.parent !== n2 && this.parent.remove(this), this.parent = n2, this.resolved = false, n2 = n2.root, n2 instanceof e2 && n2.h(this);
      }, n.prototype.onRemove = function(n2) {
        n2 = n2.root, n2 instanceof e2 && n2.a(this), this.parent = null, this.resolved = false;
      }, n.prototype.resolve = function() {
        return this.resolved || this.root instanceof e2 && (this.resolved = true), this;
      }, n.prototype.getOption = function(e3) {
        return this.options ? this.options[e3] : _;
      }, n.prototype.setOption = function(e3, t2, s2) {
        return s2 && this.options && this.options[e3] !== _ || ((this.options || (this.options = {}))[e3] = t2), this;
      }, n.prototype.setParsedOption = function(o, i2, t2) {
        this.parsedOptions || (this.parsedOptions = []);
        var n2 = this.parsedOptions, s2, d2;
        return t2 ? (s2 = n2.find(function(e3) {
          return Object.prototype.hasOwnProperty.call(e3, o);
        })) ? (d2 = s2[o], a2.setProperty(d2, t2, i2)) : ((s2 = {})[o] = a2.setProperty({}, t2, i2), n2.push(s2)) : ((d2 = {})[o] = i2, n2.push(d2)), this;
      }, n.prototype.setOptions = function(e3, t2) {
        if (e3) for (var s2 = Object.keys(e3), n2 = 0; n2 < s2.length; ++n2) this.setOption(s2[n2], e3[s2[n2]], t2);
        return this;
      }, n.prototype.toString = function() {
        var e3 = this.constructor.className, t2 = this.fullName;
        return t2.length ? e3 + " " + t2 : e3;
      }, n.u = function(n2) {
        e2 = n2;
      };
    }, { 37: 37 }], 25: [function(a2, t, i) {
      function d2(e3, t2, s, o2) {
        if (Array.isArray(t2) || (s = t2, t2 = _), c2.call(this, e3, s), t2 !== _ && !Array.isArray(t2)) throw TypeError("fieldNames must be an Array");
        this.oneof = t2 || [], this.fieldsArray = [], this.comment = o2;
      }
      function o(e3) {
        if (e3.parent) for (var t2 = 0; t2 < e3.fieldsArray.length; ++t2) e3.fieldsArray[t2].parent || e3.parent.add(e3.fieldsArray[t2]);
      }
      t.exports = d2;
      var c2 = a2(24), e2 = (((d2.prototype = Object.create(c2.prototype)).constructor = d2).className = "OneOf", a2(16)), r = a2(37);
      d2.fromJSON = function(e3, t2) {
        return new d2(e3, t2.oneof, t2.options, t2.comment);
      }, d2.prototype.toJSON = function(e3) {
        return e3 = !!e3 && !!e3.keepComments, r.toObject(["options", this.options, "oneof", this.oneof, "comment", e3 ? this.comment : _]);
      }, d2.prototype.add = function(n) {
        if (n instanceof e2) return n.parent && n.parent !== this.parent && n.parent.remove(n), this.oneof.push(n.name), this.fieldsArray.push(n), o(n.partOf = this), this;
        throw TypeError("field must be a Field");
      }, d2.prototype.remove = function(n) {
        if (!(n instanceof e2)) throw TypeError("field must be a Field");
        var t2 = this.fieldsArray.indexOf(n);
        if (0 > t2) throw Error(n + " is not a member of " + this);
        return this.fieldsArray.splice(t2, 1), -1 < (t2 = this.oneof.indexOf(n.name)) && this.oneof.splice(t2, 1), n.partOf = null, this;
      }, d2.prototype.onAdd = function(e3) {
        c2.prototype.onAdd.call(this, e3);
        for (var t2 = 0, s; t2 < this.oneof.length; ++t2) s = e3.get(this.oneof[t2]), s && !s.partOf && (s.partOf = this).fieldsArray.push(s);
        o(this);
      }, d2.prototype.onRemove = function(e3) {
        for (var t2 = 0, s; t2 < this.fieldsArray.length; ++t2) (s = this.fieldsArray[t2]).parent && s.parent.remove(s);
        c2.prototype.onRemove.call(this, e3);
      }, d2.d = function() {
        for (var e3 = Array(arguments.length), n = 0; n < arguments.length; ) e3[n] = arguments[n++];
        return function(n2, t2) {
          r.decorateType(n2.constructor).add(new d2(t2, e3)), Object.defineProperty(n2, t2, { get: r.oneOfGetter(e3), set: r.oneOfSetter(e3) });
        };
      };
    }, { 16: 16, 24: 24, 37: 37 }], 26: [function(e2, t, s) {
      function ee(U, t2, G) {
        function q(e3, t3, s2) {
          var n2 = ee.filename;
          return s2 || (ee.filename = null), Error("illegal " + (t3 || "token") + " '" + e3 + "' (" + (n2 ? n2 + ", " : "") + "line " + Y.line + ")");
        }
        function L() {
          var e3 = [], n2;
          do
            if ('"' !== (n2 = Q()) && "'" !== n2) throw q(n2);
          while (e3.push(Q()), W(n2), '"' === (n2 = J()) || "'" === n2);
          return e3.join("");
        }
        function k(s2) {
          var o2 = Q();
          switch (o2) {
            case "'":
            case '"':
              return K(o2), L();
            case "true":
            case "TRUE":
              return true;
            case "false":
            case "FALSE":
              return false;
          }
          try {
            var n2 = o2, a3 = true, r2 = 1;
            switch ("-" == (n2[0] || "") && (r2 = -1, n2 = n2.substring(1)), n2) {
              case "inf":
              case "INF":
              case "Inf":
                return r2 * (1 / 0);
              case "nan":
              case "NAN":
              case "Nan":
              case "NaN":
                return NaN;
              case "0":
                return 0;
            }
            if (i.test(n2)) return r2 * parseInt(n2, 10);
            if (l.test(n2)) return r2 * parseInt(n2, 16);
            if (T.test(n2)) return r2 * parseInt(n2, 8);
            if (S.test(n2)) return r2 * parseFloat(n2);
            throw q(n2, "number", true);
          } catch (e3) {
            if (s2 && D.test(o2)) return o2;
            throw q(o2, "value");
          }
        }
        function O(e3, t3) {
          for (var s2; t3 && ('"' === (s2 = J()) || "'" === s2) ? e3.push(L()) : e3.push([s2 = P(Q()), W("to", true) ? P(Q()) : s2]), W(",", true); ) ;
          W(";");
        }
        function P(e3, t3) {
          switch (e3) {
            case "max":
            case "MAX":
            case "Max":
              return 536870911;
            case "0":
              return 0;
          }
          if (t3 || "-" != (e3[0] || "")) {
            if (r.test(e3)) return parseInt(e3, 10);
            if (u.test(e3)) return parseInt(e3, 16);
            if (C.test(e3)) return parseInt(e3, 8);
          }
          throw q(e3, "id");
        }
        function A(o2, t3) {
          switch (t3) {
            case "option":
              return V(o2, t3), W(";"), 1;
            case "message":
              return F(o2), 1;
            case "enum":
              return N(o2), 1;
            case "service":
              var i2 = o2, a3 = t3, d3;
              if (R.test(a3 = Q())) return x(d3 = new p(a3), function(a4) {
                if (!A(d3, a4)) {
                  if ("rpc" !== a4) throw q(a4);
                  var c4 = d3, i3 = v(), n2 = a4;
                  if (!R.test(a4 = Q())) throw q(a4, "name");
                  var r2 = a4, m2, p2, l2;
                  if (W("("), W("stream", true) && (p2 = true), !D.test(a4 = Q())) throw q(a4);
                  if (m2 = a4, W(")"), W("returns"), W("("), W("stream", true) && (l2 = true), !D.test(a4 = Q())) throw q(a4);
                  a4 = a4, W(")");
                  var u2 = new E(r2, n2, m2, a4, p2, l2);
                  u2.comment = i3, x(u2, function(e3) {
                    if ("option" !== e3) throw q(e3);
                    V(u2, e3), W(";");
                  }), c4.add(u2);
                }
              }), i2.add(d3), 1;
              throw q(a3, "service name");
            case "extend":
              var c3 = o2, i2 = t3, s2;
              if (D.test(i2 = Q())) return s2 = i2, x(null, function(e3) {
                switch (e3) {
                  case "required":
                  case "repeated":
                    H(c3, e3, s2);
                    break;
                  case "optional":
                    H(c3, $ ? "proto3_optional" : "optional", s2);
                    break;
                  default:
                    if (!$ || !D.test(e3)) throw q(e3);
                    K(e3), H(c3, "optional", s2);
                }
              }), 1;
              throw q(i2, "reference");
          }
        }
        function x(s2, t3, o2) {
          var n2 = Y.line, e3;
          if (s2 && ("string" != typeof s2.comment && (s2.comment = v()), s2.filename = ee.filename), W("{", true)) {
            for (; "}" !== (e3 = Q()); ) t3(e3);
            W(";", true);
          } else o2 && o2(), W(";"), s2 && ("string" != typeof s2.comment || M) && (s2.comment = v(n2) || s2.comment);
        }
        function F(e3, t3) {
          if (!R.test(t3 = Q())) throw q(t3, "type name");
          var a3 = new n(t3);
          x(a3, function(d3) {
            if (!A(a3, d3)) switch (d3) {
              case "map":
                var t4 = a3, i2 = (W("<"), Q());
                if (y.mapKey[i2] === _) throw q(i2, "type");
                W(",");
                var p2 = Q();
                if (!D.test(p2)) throw q(p2, "type");
                W(">");
                var r2 = Q();
                if (!R.test(r2)) throw q(r2, "name");
                W("=");
                var l2 = new c2(X(r2), P(Q()), i2, p2);
                x(l2, function(e4) {
                  if ("option" !== e4) throw q(e4);
                  V(l2, e4), W(";");
                }, function() {
                  j(l2);
                }), t4.add(l2);
                break;
              case "required":
              case "repeated":
                H(a3, d3);
                break;
              case "optional":
                H(a3, $ ? "proto3_optional" : "optional");
                break;
              case "oneof":
                if (r2 = a3, i2 = d3, !R.test(i2 = Q())) throw q(i2, "name");
                var s2 = new m(X(i2));
                x(s2, function(e4) {
                  "option" === e4 ? (V(s2, e4), W(";")) : (K(e4), H(s2, "optional"));
                }), r2.add(s2);
                break;
              case "extensions":
                O(a3.extensions || (a3.extensions = []));
                break;
              case "reserved":
                O(a3.reserved || (a3.reserved = []), true);
                break;
              default:
                if (!$ || !D.test(d3)) throw q(d3);
                K(d3), H(a3, "optional");
            }
          }), e3.add(a3);
        }
        function H(c3, t3, i2) {
          var p2 = Q();
          if ("group" === p2) {
            var l2 = c3, o2 = t3, E2 = Q(), T2, C2;
            if (R.test(E2)) return C2 = g.lcFirst(E2), E2 === C2 && (E2 = g.ucFirst(E2)), W("="), S2 = P(Q()), (T2 = new n(E2)).group = true, (C2 = new d2(C2, S2, E2, o2)).filename = ee.filename, x(T2, function(e3) {
              switch (e3) {
                case "option":
                  V(T2, e3), W(";");
                  break;
                case "required":
                case "repeated":
                  H(T2, e3);
                  break;
                case "optional":
                  H(T2, $ ? "proto3_optional" : "optional");
                  break;
                case "message":
                  F(T2);
                  break;
                case "enum":
                  N(T2);
                  break;
                default:
                  throw q(e3);
              }
            }), void l2.add(T2).add(C2);
            throw q(E2, "name");
          }
          for (; p2.endsWith(".") || J().startsWith("."); ) p2 += Q();
          if (!D.test(p2)) throw q(p2, "type");
          var S2 = Q();
          if (!R.test(S2)) throw q(S2, "name");
          S2 = X(S2), W("=");
          var O2 = new d2(S2, P(Q()), p2, t3, i2);
          x(O2, function(e3) {
            if ("option" !== e3) throw q(e3);
            V(O2, e3), W(";");
          }, function() {
            j(O2);
          }), "proto3_optional" === t3 ? (o2 = new m("_" + S2), O2.setOption("proto3_optional", true), o2.add(O2), c3.add(o2)) : c3.add(O2), $ || !O2.repeated || y.packed[p2] === _ && y.basic[p2] !== _ || O2.setOption("packed", false, true);
        }
        function N(e3, t3) {
          if (!R.test(t3 = Q())) throw q(t3, "name");
          var a3 = new o(t3);
          x(a3, function(s2) {
            switch (s2) {
              case "option":
                V(a3, s2), W(";");
                break;
              case "reserved":
                O(a3.reserved || (a3.reserved = []), true);
                break;
              default:
                var t4 = a3, o2 = s2;
                if (!R.test(o2)) throw q(o2, "name");
                W("=");
                var n2 = P(Q(), true), i2 = { options: _, setOption: function(e4, t5) {
                  this.options === _ && (this.options = {}), this.options[e4] = t5;
                } };
                return x(i2, function(e4) {
                  if ("option" !== e4) throw q(e4);
                  V(i2, e4), W(";");
                }, function() {
                  j(i2);
                }), void t4.add(o2, n2, i2.comment, i2.options);
            }
          }), e3.add(a3);
        }
        function V(o2, t3) {
          var a3 = W("(", true);
          if (!D.test(t3 = Q())) throw q(t3, "name");
          var d3 = t3, c3 = d3, a3 = (a3 && (W(")"), c3 = d3 = "(" + d3 + ")", t3 = J(), f.test(t3) && (m2 = t3.slice(1), d3 += t3, Q())), W("="), (function n2(a4, i2) {
            if (W("{", true)) {
              for (var t4 = {}; !W("}", true); ) {
                if (!R.test(oe = Q())) throw q(oe, "name");
                if (null === oe) throw q(oe, "end of input");
                var r2 = oe, d4, c4;
                if (W(":", true), "{" === J()) d4 = n2(a4, i2 + "." + oe);
                else if ("[" !== J()) d4 = k(true), B(a4, i2 + "." + oe, d4);
                else if (d4 = [], W("[", true)) {
                  for (; c4 = k(true), d4.push(c4), W(",", true); ) ;
                  W("]"), void 0 !== c4 && B(a4, i2 + "." + oe, c4);
                }
                var m3 = t4[r2];
                m3 && (d4 = [].concat(m3).concat(d4)), t4[r2] = d4, W(",", true), W(";", true);
              }
              return t4;
            }
            var p2 = k(true);
            return B(a4, i2, p2), p2;
          })(o2, d3)), m2;
          t3 = c3, d3 = a3, c3 = m2, (a3 = o2).setParsedOption && a3.setParsedOption(t3, d3, c3);
        }
        function B(e3, t3, s2) {
          e3.setOption && e3.setOption(t3, s2);
        }
        function j(e3) {
          if (W("[", true)) {
            for (; V(e3, "option"), W(",", true); ) ;
            W("]");
          }
        }
        t2 instanceof I || (G = t2, t2 = new I());
        for (var M = (G = G || ee.defaults).preferTrailingComment || false, Y = a2(U, G.alternateCommentMode || false), Q = Y.next, K = Y.push, J = Y.peek, W = Y.skip, v = Y.cmnt, b = true, $ = false, z = t2, X = G.keepCase ? function(e3) {
          return e3;
        } : g.camelCase, Z, te, ne, se, oe, ie, re; null !== (oe = Q()); ) switch (oe) {
          case "package":
            if (!b) throw q(oe);
            if (Z !== _) throw q("package");
            if (Z = Q(), !D.test(Z)) throw q(Z, "name");
            z = z.define(Z), W(";");
            break;
          case "import":
            if (!b) throw q(oe);
            switch (re = ie = void 0, J()) {
              case "weak":
                re = ne = ne || [], Q();
                break;
              case "public":
                Q();
              default:
                re = te = te || [];
            }
            ie = L(), W(";"), re.push(ie);
            break;
          case "syntax":
            if (!b) throw q(oe);
            if (W("="), se = L(), !($ = "proto3" === se) && "proto2" !== se) throw q(se, "syntax");
            W(";");
            break;
          case "option":
            V(z, oe), W(";");
            break;
          default:
            if (A(z, oe)) {
              b = false;
              continue;
            }
            throw q(oe);
        }
        return ee.filename = null, { package: Z, imports: te, weakImports: ne, syntax: se, root: t2 };
      }
      (t.exports = ee).filename = null, ee.defaults = { keepCase: false };
      var a2 = e2(34), I = e2(29), n = e2(35), d2 = e2(16), c2 = e2(20), m = e2(25), o = e2(15), p = e2(33), E = e2(22), y = e2(36), g = e2(37), i = /^[1-9][0-9]*$/, r = /^-?[1-9][0-9]*$/, l = /^0[x][0-9a-fA-F]+$/, u = /^-?0[x][0-9a-fA-F]+$/, T = /^0[0-7]+$/, C = /^-?0[0-7]+$/, S = /^(?![eE])[0-9]*(?:\.[0-9]*)?(?:[eE][+-]?[0-9]+)?$/, R = /^[a-zA-Z_][a-zA-Z_0-9]*$/, D = /^(?:\.?[a-zA-Z_][a-zA-Z_0-9]*)(?:\.[a-zA-Z_][a-zA-Z_0-9]*)*$/, f = /^(?:\.[a-zA-Z_][a-zA-Z_0-9]*)+$/;
    }, { 15: 15, 16: 16, 20: 20, 22: 22, 25: 25, 29: 29, 33: 33, 34: 34, 35: 35, 36: 36, 37: 37 }], 27: [function(m, t, i) {
      function E(e3, t2) {
        return RangeError("index out of range: " + e3.pos + " + " + (t2 || 1) + " > " + e3.len);
      }
      function n(e3) {
        this.buf = e3, this.pos = 0, this.len = e3.length;
      }
      function u() {
        return p.Buffer ? function(e3) {
          return (n.create = function(e4) {
            return p.Buffer.isBuffer(e4) ? new c2(e4) : o(e4);
          })(e3);
        } : o;
      }
      function g() {
        var n2 = new e2(0, 0), t2 = 0;
        if (!(4 < this.len - this.pos)) {
          for (; 3 > t2; ++t2) {
            if (this.pos >= this.len) throw E(this);
            if (n2.lo = (n2.lo | (127 & this.buf[this.pos]) << 7 * t2) >>> 0, 128 > this.buf[this.pos++]) return n2;
          }
          return n2.lo = (n2.lo | (127 & this.buf[this.pos++]) << 7 * t2) >>> 0, n2;
        }
        for (; 4 > t2; ++t2) if (n2.lo = (n2.lo | (127 & this.buf[this.pos]) << 7 * t2) >>> 0, 128 > this.buf[this.pos++]) return n2;
        if (n2.lo = (n2.lo | (127 & this.buf[this.pos]) << 28) >>> 0, n2.hi = (n2.hi | (127 & this.buf[this.pos]) >> 4) >>> 0, 128 > this.buf[this.pos++]) return n2;
        if (t2 = 0, 4 < this.len - this.pos) {
          for (; 5 > t2; ++t2) if (n2.hi = (n2.hi | (127 & this.buf[this.pos]) << 7 * t2 + 3) >>> 0, 128 > this.buf[this.pos++]) return n2;
        } else for (; 5 > t2; ++t2) {
          if (this.pos >= this.len) throw E(this);
          if (n2.hi = (n2.hi | (127 & this.buf[this.pos]) << 7 * t2 + 3) >>> 0, 128 > this.buf[this.pos++]) return n2;
        }
        throw Error("invalid varint encoding");
      }
      function l(e3, t2) {
        return (e3[t2 - 4] | e3[t2 - 3] << 8 | e3[t2 - 2] << 16 | e3[t2 - 1] << 24) >>> 0;
      }
      function d2() {
        if (this.pos + 8 > this.len) throw E(this, 8);
        return new e2(l(this.buf, this.pos += 4), l(this.buf, this.pos += 4));
      }
      t.exports = n;
      var p = m(39), e2 = p.LongBits, s = p.utf8, o = "undefined" == typeof Uint8Array ? function(e3) {
        if (Array.isArray(e3)) return new n(e3);
        throw Error("illegal buffer");
      } : function(e3) {
        if (e3 instanceof Uint8Array || Array.isArray(e3)) return new n(e3);
        throw Error("illegal buffer");
      }, c2, T;
      n.create = u(), n.prototype.c = p.Array.prototype.subarray || p.Array.prototype.slice, n.prototype.uint32 = (T = 4294967295, function() {
        if (T = (127 & this.buf[this.pos]) >>> 0, 128 > this.buf[this.pos++] || (T = (T | (127 & this.buf[this.pos]) << 7) >>> 0, 128 > this.buf[this.pos++] || (T = (T | (127 & this.buf[this.pos]) << 14) >>> 0, 128 > this.buf[this.pos++] || (T = (T | (127 & this.buf[this.pos]) << 21) >>> 0, 128 > this.buf[this.pos++] || (T = (T | (15 & this.buf[this.pos]) << 28) >>> 0, 128 > this.buf[this.pos++] || !((this.pos += 5) > this.len)))))) return T;
        throw this.pos = this.len, E(this, 10);
      }), n.prototype.int32 = function() {
        return 0 | this.uint32();
      }, n.prototype.sint32 = function() {
        var e3 = this.uint32();
        return 0 | e3 >>> 1 ^ -(1 & e3);
      }, n.prototype.bool = function() {
        return 0 !== this.uint32();
      }, n.prototype.fixed32 = function() {
        if (this.pos + 4 > this.len) throw E(this, 4);
        return l(this.buf, this.pos += 4);
      }, n.prototype.sfixed32 = function() {
        if (this.pos + 4 > this.len) throw E(this, 4);
        return 0 | l(this.buf, this.pos += 4);
      }, n.prototype.float = function() {
        if (this.pos + 4 > this.len) throw E(this, 4);
        var e3 = p.float.readFloatLE(this.buf, this.pos);
        return this.pos += 4, e3;
      }, n.prototype.double = function() {
        if (this.pos + 8 > this.len) throw E(this, 4);
        var e3 = p.float.readDoubleLE(this.buf, this.pos);
        return this.pos += 8, e3;
      }, n.prototype.bytes = function() {
        var e3 = this.uint32(), s2 = this.pos, o2 = this.pos + e3;
        if (o2 > this.len) throw E(this, e3);
        return this.pos += e3, Array.isArray(this.buf) ? this.buf.slice(s2, o2) : s2 === o2 ? (e3 = p.Buffer) ? e3.alloc(0) : new this.buf.constructor(0) : this.c.call(this.buf, s2, o2);
      }, n.prototype.string = function() {
        var e3 = this.bytes();
        return s.read(e3, 0, e3.length);
      }, n.prototype.skip = function(e3) {
        if ("number" == typeof e3) {
          if (this.pos + e3 > this.len) throw E(this, e3);
          this.pos += e3;
        } else do
          if (this.pos >= this.len) throw E(this);
        while (128 & this.buf[this.pos++]);
        return this;
      }, n.prototype.skipType = function(e3) {
        switch (e3) {
          case 0:
            this.skip();
            break;
          case 1:
            this.skip(8);
            break;
          case 2:
            this.skip(this.uint32());
            break;
          case 3:
            for (; 4 != (e3 = 7 & this.uint32()); ) this.skipType(e3);
            break;
          case 5:
            this.skip(4);
            break;
          default:
            throw Error("invalid wire type " + e3 + " at offset " + this.pos);
        }
        return this;
      }, n.u = function(e3) {
        c2 = e3, n.create = u(), c2.u();
        var t2 = p.Long ? "toLong" : "toNumber";
        p.merge(n.prototype, { int64: function() {
          return g.call(this)[t2](false);
        }, uint64: function() {
          return g.call(this)[t2](true);
        }, sint64: function() {
          return g.call(this).zzDecode()[t2](false);
        }, fixed64: function() {
          return d2.call(this)[t2](true);
        }, sfixed64: function() {
          return d2.call(this)[t2](false);
        } });
      };
    }, { 39: 39 }], 28: [function(o, t, i) {
      function n(e2) {
        s.call(this, e2);
      }
      t.exports = n;
      var s = o(27), r = ((n.prototype = Object.create(s.prototype)).constructor = n, o(39));
      n.u = function() {
        r.Buffer && (n.prototype.c = r.Buffer.prototype.slice);
      }, n.prototype.string = function() {
        var n2 = this.uint32();
        return this.buf.utf8Slice ? this.buf.utf8Slice(this.pos, this.pos = e(this.pos + n2, this.len)) : this.buf.toString("utf-8", this.pos, this.pos = e(this.pos + n2, this.len));
      }, n.u();
    }, { 27: 27, 39: 39 }], 29: [function(c2, t, i) {
      function n(e3) {
        a2.call(this, "", e3), this.deferred = [], this.files = [];
      }
      function m() {
      }
      function l(s2, t2) {
        var o2 = t2.parent.lookup(t2.extend), i2;
        if (o2) return i2 = new e2(t2.fullName, t2.id, t2.type, t2.rule, _, t2.options), o2.get(i2.name) || ((i2.declaringField = t2).extensionField = i2, o2.add(i2)), 1;
      }
      t.exports = n;
      var a2 = c2(23), e2 = (((n.prototype = Object.create(a2.prototype)).constructor = n).className = "Root", c2(16)), s = c2(15), o = c2(25), E = c2(37), u, g, T;
      n.fromJSON = function(e3, t2) {
        return t2 = t2 || new n(), e3.options && t2.setOptions(e3.options), t2.addJSON(e3.nested);
      }, n.prototype.resolvePath = E.path.resolve, n.prototype.fetch = E.fetch, n.prototype.load = function C(d2, p, y2) {
        function S(e3, t3) {
          if (y2) {
            if (o2) throw e3;
            var s2 = y2;
            y2 = null, s2(e3, t3);
          }
        }
        function O(e3) {
          var n2 = e3.lastIndexOf("google/protobuf/");
          return -1 < n2 && (e3 = e3.substring(n2), e3 in T) ? e3 : null;
        }
        function f(s2, t3) {
          try {
            if (E.isString(t3) && "{" == (t3[0] || "") && (t3 = JSON.parse(t3)), E.isString(t3)) {
              g.filename = s2;
              var d3 = g(t3, c3, p), r = 0, m2;
              if (d3.imports) for (; r < d3.imports.length; ++r) (m2 = O(d3.imports[r]) || c3.resolvePath(s2, d3.imports[r])) && a3(m2);
              if (d3.weakImports) for (r = 0; r < d3.weakImports.length; ++r) (m2 = O(d3.weakImports[r]) || c3.resolvePath(s2, d3.weakImports[r])) && a3(m2, true);
            } else c3.setOptions(t3.options).addJSON(t3.nested);
          } catch (e3) {
            S(e3);
          }
          o2 || u2 || S(null, c3);
        }
        function a3(e3, s2) {
          if (e3 = O(e3) || e3, !~c3.files.indexOf(e3)) if (c3.files.push(e3), e3 in T) o2 ? f(e3, T[e3]) : (++u2, setTimeout(function() {
            --u2, f(e3, T[e3]);
          }));
          else if (o2) {
            var i2;
            try {
              i2 = E.fs.readFileSync(e3).toString("utf8");
            } catch (e4) {
              return void (s2 || S(e4));
            }
            f(e3, i2);
          } else ++u2, c3.fetch(e3, function(n2, t3) {
            --u2, y2 && (n2 ? s2 ? u2 || S(null, c3) : S(n2) : f(e3, t3));
          });
        }
        "function" == typeof p && (y2 = p, p = _);
        var c3 = this;
        if (!y2) return E.asPromise(C, c3, d2, p);
        var o2 = y2 === m, u2 = 0;
        E.isString(d2) && (d2 = [d2]);
        for (var t2 = 0, I; t2 < d2.length; ++t2) (I = c3.resolvePath("", d2[t2])) && a3(I);
        return o2 ? c3 : (u2 || S(null, c3), _);
      }, n.prototype.loadSync = function(e3, t2) {
        if (E.isNode) return this.load(e3, t2, m);
        throw Error("not supported");
      }, n.prototype.resolveAll = function() {
        if (this.deferred.length) throw Error("unresolvable extensions: " + this.deferred.map(function(e3) {
          return "'extend " + e3.extend + "' in " + e3.parent.fullName;
        }).join(", "));
        return a2.prototype.resolveAll.call(this);
      };
      var y = /^[A-Z]/;
      n.prototype.h = function(r) {
        if (r instanceof e2) r.extend === _ || r.extensionField || l(0, r) || this.deferred.push(r);
        else if (r instanceof s) y.test(r.name) && (r.parent[r.name] = r.values);
        else if (!(r instanceof o)) {
          if (r instanceof u) for (var t2 = 0; t2 < this.deferred.length; ) l(0, this.deferred[t2]) ? this.deferred.splice(t2, 1) : ++t2;
          for (var a3 = 0; a3 < r.nestedArray.length; ++a3) this.h(r.f[a3]);
          y.test(r.name) && (r.parent[r.name] = r);
        }
      }, n.prototype.a = function(o2) {
        var t2;
        if (o2 instanceof e2) o2.extend !== _ && (o2.extensionField ? (o2.extensionField.parent.remove(o2.extensionField), o2.extensionField = null) : -1 < (t2 = this.deferred.indexOf(o2)) && this.deferred.splice(t2, 1));
        else if (o2 instanceof s) y.test(o2.name) && delete o2.parent[o2.name];
        else if (o2 instanceof a2) {
          for (var r = 0; r < o2.nestedArray.length; ++r) this.a(o2.f[r]);
          y.test(o2.name) && delete o2.parent[o2.name];
        }
      }, n.u = function(e3, t2, s2) {
        u = e3, g = t2, T = s2;
      };
    }, { 15: 15, 16: 16, 23: 23, 25: 25, 37: 37 }], 30: [function(e2, t, s) {
      t.exports = {};
    }, {}], 31: [function(e2, t, s) {
      s.Service = e2(32);
    }, { 32: 32 }], 32: [function(e2, t, s) {
      function n(e3, t2, s2) {
        if ("function" != typeof e3) throw TypeError("rpcImpl must be a function");
        a2.EventEmitter.call(this), this.rpcImpl = e3, this.requestDelimited = !!t2, this.responseDelimited = !!s2;
      }
      t.exports = n;
      var a2 = e2(39);
      ((n.prototype = Object.create(a2.EventEmitter.prototype)).constructor = n).prototype.rpcCall = function s2(d2, n2, c2, i, e3) {
        if (!i) throw TypeError("request must be specified");
        var r = this;
        if (!e3) return a2.asPromise(s2, r, d2, n2, c2, i);
        if (!r.rpcImpl) return setTimeout(function() {
          e3(Error("already ended"));
        }, 0), _;
        try {
          return r.rpcImpl(d2, n2[r.requestDelimited ? "encodeDelimited" : "encode"](i).finish(), function(n3, t2) {
            if (n3) return r.emit("error", n3, d2), e3(n3);
            if (null === t2) return r.end(true), _;
            if (!(t2 instanceof c2)) try {
              t2 = c2[r.responseDelimited ? "decodeDelimited" : "decode"](t2);
            } catch (n4) {
              return r.emit("error", n4, d2), e3(n4);
            }
            return r.emit("data", t2, d2), e3(null, t2);
          });
        } catch (n3) {
          return r.emit("error", n3, d2), setTimeout(function() {
            e3(n3);
          }, 0), _;
        }
      }, n.prototype.end = function(e3) {
        return this.rpcImpl && (e3 || this.rpcImpl(null, null, null), this.rpcImpl = null, this.emit("end").off()), this;
      };
    }, { 39: 39 }], 33: [function(a2, t, i) {
      function d2(n2, t2) {
        e2.call(this, n2, t2), this.methods = {}, this.l = null;
      }
      function n(e3) {
        return e3.l = null, e3;
      }
      t.exports = d2;
      var e2 = a2(23), o = (((d2.prototype = Object.create(e2.prototype)).constructor = d2).className = "Service", a2(22)), c2 = a2(37), m = a2(31);
      d2.fromJSON = function(s, t2) {
        var i2 = new d2(s, t2.options);
        if (t2.methods) for (var n2 = Object.keys(t2.methods), r = 0; r < n2.length; ++r) i2.add(o.fromJSON(n2[r], t2.methods[n2[r]]));
        return t2.nested && i2.addJSON(t2.nested), i2.comment = t2.comment, i2;
      }, d2.prototype.toJSON = function(s) {
        var t2 = e2.prototype.toJSON.call(this, s), o2 = !!s && !!s.keepComments;
        return c2.toObject(["options", t2 && t2.options || _, "methods", e2.arrayToJSON(this.methodsArray, s) || {}, "nested", t2 && t2.nested || _, "comment", o2 ? this.comment : _]);
      }, Object.defineProperty(d2.prototype, "methodsArray", { get: function() {
        return this.l || (this.l = c2.toArray(this.methods));
      } }), d2.prototype.get = function(n2) {
        return this.methods[n2] || e2.prototype.get.call(this, n2);
      }, d2.prototype.resolveAll = function() {
        for (var n2 = this.methodsArray, t2 = 0; t2 < n2.length; ++t2) n2[t2].resolve();
        return e2.prototype.resolve.call(this);
      }, d2.prototype.add = function(s) {
        if (this.get(s.name)) throw Error("duplicate name '" + s.name + "' in " + this);
        return s instanceof o ? n((this.methods[s.name] = s).parent = this) : e2.prototype.add.call(this, s);
      }, d2.prototype.remove = function(s) {
        if (s instanceof o) {
          if (this.methods[s.name] !== s) throw Error(s + " is not a member of " + this);
          return delete this.methods[s.name], s.parent = null, n(this);
        }
        return e2.prototype.remove.call(this, s);
      }, d2.prototype.create = function(a3, t2, i2) {
        for (var n2 = new m.Service(a3, t2, i2), e3 = 0, d3, p; e3 < this.methodsArray.length; ++e3) p = c2.lcFirst((d3 = this.l[e3]).resolve().name).replace(/[^$\w_]/g, ""), n2[p] = c2.codegen(["r", "c"], c2.isReserved(p) ? p + "_" : p)("return this.rpcCall(m,q,s,r,c)")({ m: d3, q: d3.resolvedRequestType.ctor, s: d3.resolvedResponseType.ctor });
        return n2;
      };
    }, { 22: 22, 23: 23, 31: 31, 37: 37 }], 34: [function(o, t, i) {
      function n(e2) {
        return e2.replace(u, function(e3, t2) {
          return "\\" === t2 || "" === t2 ? t2 : r[t2] || "";
        });
      }
      function a2(T, C) {
        function a3(e2) {
          return Error("illegal " + e2 + " (line " + I + ")");
        }
        function y(e2) {
          return T[0 | e2] || "";
        }
        function t2(a4, d3, i3) {
          var p2 = { type: T[0 | a4++] || "", lineEmpty: false, leading: i3 }, i3 = C ? 2 : 3, e2 = a4 - i3, E2;
          do
            if (0 > --e2 || "\n" == (E2 = T[0 | e2] || "")) {
              p2.lineEmpty = true;
              break;
            }
          while (" " === E2 || "	" === E2);
          for (var g2 = T.substring(a4, d3).split(l), o3 = 0; o3 < g2.length; ++o3) g2[o3] = g2[o3].replace(C ? m : c2, "").trim();
          p2.text = g2.join("\n").trim(), A[I] = p2, R = I;
        }
        function i2(e2) {
          var n2 = g(e2), e2 = T.substring(e2, n2);
          return /^\s*\/\//.test(e2);
        }
        function g(e2) {
          for (var t3 = e2; t3 < O && "\n" !== y(t3); ) t3++;
          return t3;
        }
        function o2() {
          if (0 < N.length) return N.shift();
          if (M) {
            var c3 = "'" === M ? d3 : s, m2 = (c3.lastIndex = S - 1, c3.exec(T));
            if (m2) return S = c3.lastIndex, r2(M), M = null, n(m2[1]);
            throw a3("string");
          }
          var d3 = 0 === S, l2, _2, R2, A2, v;
          do {
            if (S === O) return null;
            for (l2 = false; E.test(R2 = y(S)); ) if ("\n" === R2 && (d3 = true, ++I), ++S === O) return null;
            if ("/" === y(S)) {
              if (++S === O) throw a3("comment");
              if ("/" !== y(S)) {
                if ("*" !== (R2 = y(S))) return "/";
                A2 = S + 1, v = C || "*" === y(A2);
                do
                  if ("\n" === R2 && ++I, ++S === O) throw a3("comment");
                while (_2 = R2, R2 = y(S), "*" !== _2 || "/" !== R2);
                ++S, v && (t2(A2, S - 2, d3), d3 = true);
              } else if (C) {
                if (v = false, i2((A2 = S) - 1)) for (v = true; (S = g(S)) !== O && (S++, d3 && i2(S)); ) ;
                else S = e(O, g(S) + 1);
                v && (t2(A2, S, d3), d3 = true), I++;
              } else {
                for (v = "/" === y(A2 = S + 1); "\n" !== y(++S); ) if (S === O) return null;
                ++S, v && (t2(A2, S - 1, d3), d3 = true), ++I;
              }
              l2 = true;
            }
          } while (l2);
          var h = S;
          if (p.lastIndex = 0, !p.test(y(h++))) for (; h < O && !p.test(y(h)); ) ++h;
          return c3 = T.substring(S, S = h), '"' != c3 && "'" != c3 || (M = c3), c3;
        }
        function r2(e2) {
          N.push(e2);
        }
        function u2() {
          if (!N.length) {
            var e2 = o2();
            if (null === e2) return null;
            r2(e2);
          }
          return N[0];
        }
        T = T.toString();
        var S = 0, O = T.length, I = 1, R = 0, A = {}, N = [], M = null;
        return Object.defineProperty({ next: o2, peek: u2, push: r2, skip: function(e2, t3) {
          var s2 = u2();
          if (s2 === e2) return o2(), true;
          if (t3) return false;
          throw a3("token '" + s2 + "', '" + e2 + "' expected");
        }, cmnt: function(e2) {
          var t3 = null, s2;
          return e2 === _ ? (s2 = A[I - 1], delete A[I - 1], s2 && (C || "*" === s2.type || s2.lineEmpty) && (t3 = s2.leading ? s2.text : null)) : (R < e2 && u2(), s2 = A[e2], delete A[e2], !s2 || s2.lineEmpty || !C && "/" !== s2.type || (t3 = s2.leading ? null : s2.text)), t3;
        } }, "line", { get: function() {
          return I;
        } });
      }
      t.exports = a2;
      var p = /[\s{}=;:[\],'"()<>]/g, s = /(?:"([^"\\]*(?:\\.[^"\\]*)*)")/g, d2 = /(?:'([^'\\]*(?:\\.[^'\\]*)*)')/g, c2 = /^ *[*/]+ */, m = /^\s*\*?\/*/, l = /\n/g, E = /\s/, u = /\\(.?)/g, r = { 0: "\0", r: "\r", n: "\n", t: "	" };
      a2.unescape = n;
    }, {}], 35: [function(E, t, i) {
      function g(e3, t2) {
        m.call(this, e3, t2), this.fields = {}, this.oneofs = _, this.extensions = _, this.reserved = _, this.group = _, this.p = null, this.e = null, this.v = null, this.b = null;
      }
      function n(e3) {
        return e3.p = e3.e = e3.v = null, delete e3.encode, delete e3.decode, delete e3.verify, e3;
      }
      t.exports = g;
      var m = E(23), o = (((g.prototype = Object.create(m.prototype)).constructor = g).className = "Type", E(15)), u = E(25), T = E(16), C = E(20), a2 = E(33), r = E(21), e2 = E(27), s = E(42), c2 = E(37), d2 = E(14), p = E(13), l = E(40), S = E(12), y = E(41);
      Object.defineProperties(g.prototype, { fieldsById: { get: function() {
        if (!this.p) {
          this.p = {};
          for (var e3 = Object.keys(this.fields), t2 = 0; t2 < e3.length; ++t2) {
            var s2 = this.fields[e3[t2]], o2 = s2.id;
            if (this.p[o2]) throw Error("duplicate id " + o2 + " in " + this);
            this.p[o2] = s2;
          }
        }
        return this.p;
      } }, fieldsArray: { get: function() {
        return this.e || (this.e = c2.toArray(this.fields));
      } }, oneofsArray: { get: function() {
        return this.v || (this.v = c2.toArray(this.oneofs));
      } }, ctor: { get: function() {
        return this.b || (this.ctor = g.generateConstructor(this)());
      }, set: function(e3) {
        for (var t2 = e3.prototype, s2 = (t2 instanceof r || ((e3.prototype = new r()).constructor = e3, c2.merge(e3.prototype, t2)), e3.$type = e3.prototype.$type = this, c2.merge(e3, r, true), this.b = e3, 0); s2 < this.fieldsArray.length; ++s2) this.e[s2].resolve();
        for (var o2 = {}, s2 = 0; s2 < this.oneofsArray.length; ++s2) o2[this.v[s2].resolve().name] = { get: c2.oneOfGetter(this.v[s2].oneof), set: c2.oneOfSetter(this.v[s2].oneof) };
        s2 && Object.defineProperties(e3.prototype, o2);
      } } }), g.generateConstructor = function(e3) {
        for (var t2 = c2.codegen(["p"], e3.name), n2 = 0, s2; n2 < e3.fieldsArray.length; ++n2) (s2 = e3.e[n2]).map ? t2("this%s={}", c2.safeProp(s2.name)) : s2.repeated && t2("this%s=[]", c2.safeProp(s2.name));
        return t2("if(p)for(var ks=Object.keys(p),i=0;i<ks.length;++i)if(p[ks[i]]!=null)")("this[ks[i]]=p[ks[i]]");
      }, g.fromJSON = function(d3, t2) {
        for (var i2 = new g(d3, t2.options), n2 = (i2.extensions = t2.extensions, i2.reserved = t2.reserved, Object.keys(t2.fields)), c3 = 0; c3 < n2.length; ++c3) i2.add((void 0 === t2.fields[n2[c3]].keyType ? T : C).fromJSON(n2[c3], t2.fields[n2[c3]]));
        if (t2.oneofs) for (n2 = Object.keys(t2.oneofs), c3 = 0; c3 < n2.length; ++c3) i2.add(u.fromJSON(n2[c3], t2.oneofs[n2[c3]]));
        if (t2.nested) for (n2 = Object.keys(t2.nested), c3 = 0; c3 < n2.length; ++c3) {
          var p2 = t2.nested[n2[c3]];
          i2.add((p2.id === _ ? p2.fields === _ ? p2.values === _ ? p2.methods === _ ? m : a2 : o : g : T).fromJSON(n2[c3], p2));
        }
        return t2.extensions && t2.extensions.length && (i2.extensions = t2.extensions), t2.reserved && t2.reserved.length && (i2.reserved = t2.reserved), t2.group && (i2.group = true), t2.comment && (i2.comment = t2.comment), i2;
      }, g.prototype.toJSON = function(e3) {
        var t2 = m.prototype.toJSON.call(this, e3), s2 = !!e3 && !!e3.keepComments;
        return c2.toObject(["options", t2 && t2.options || _, "oneofs", m.arrayToJSON(this.oneofsArray, e3), "fields", m.arrayToJSON(this.fieldsArray.filter(function(e4) {
          return !e4.declaringField;
        }), e3) || {}, "extensions", this.extensions && this.extensions.length ? this.extensions : _, "reserved", this.reserved && this.reserved.length ? this.reserved : _, "group", this.group || _, "nested", t2 && t2.nested || _, "comment", s2 ? this.comment : _]);
      }, g.prototype.resolveAll = function() {
        for (var e3 = this.fieldsArray, t2 = 0; t2 < e3.length; ) e3[t2++].resolve();
        for (var s2 = this.oneofsArray, t2 = 0; t2 < s2.length; ) s2[t2++].resolve();
        return m.prototype.resolveAll.call(this);
      }, g.prototype.get = function(e3) {
        return this.fields[e3] || this.oneofs && this.oneofs[e3] || this.nested && this.nested[e3] || null;
      }, g.prototype.add = function(e3) {
        if (this.get(e3.name)) throw Error("duplicate name '" + e3.name + "' in " + this);
        if (e3 instanceof T && e3.extend === _) {
          if ((this.p || this.fieldsById)[e3.id]) throw Error("duplicate id " + e3.id + " in " + this);
          if (this.isReservedId(e3.id)) throw Error("id " + e3.id + " is reserved in " + this);
          if (this.isReservedName(e3.name)) throw Error("name '" + e3.name + "' is reserved in " + this);
          return e3.parent && e3.parent.remove(e3), (this.fields[e3.name] = e3).message = this, e3.onAdd(this), n(this);
        }
        return e3 instanceof u ? (this.oneofs || (this.oneofs = {}), (this.oneofs[e3.name] = e3).onAdd(this), n(this)) : m.prototype.add.call(this, e3);
      }, g.prototype.remove = function(e3) {
        if (e3 instanceof T && e3.extend === _) {
          if (this.fields && this.fields[e3.name] === e3) return delete this.fields[e3.name], e3.parent = null, e3.onRemove(this), n(this);
          throw Error(e3 + " is not a member of " + this);
        }
        if (e3 instanceof u) {
          if (this.oneofs && this.oneofs[e3.name] === e3) return delete this.oneofs[e3.name], e3.parent = null, e3.onRemove(this), n(this);
          throw Error(e3 + " is not a member of " + this);
        }
        return m.prototype.remove.call(this, e3);
      }, g.prototype.isReservedId = function(e3) {
        return m.isReservedId(this.reserved, e3);
      }, g.prototype.isReservedName = function(e3) {
        return m.isReservedName(this.reserved, e3);
      }, g.prototype.create = function(e3) {
        return new this.ctor(e3);
      }, g.prototype.setup = function() {
        for (var o2 = this.fullName, a3 = [], i2 = 0; i2 < this.fieldsArray.length; ++i2) a3.push(this.e[i2].resolve().resolvedType);
        this.encode = d2(this)({ Writer: s, types: a3, util: c2 }), this.decode = p(this)({ Reader: e2, types: a3, util: c2 }), this.verify = l(this)({ types: a3, util: c2 }), this.fromObject = S.fromObject(this)({ types: a3, util: c2 }), this.toObject = S.toObject(this)({ types: a3, util: c2 });
        var o2 = y[o2], m2;
        return o2 && ((m2 = Object.create(this)).fromObject = this.fromObject, this.fromObject = o2.fromObject.bind(m2), m2.toObject = this.toObject, this.toObject = o2.toObject.bind(m2)), this;
      }, g.prototype.encode = function(e3, t2) {
        return this.setup().encode(e3, t2);
      }, g.prototype.encodeDelimited = function(e3, t2) {
        return this.encode(e3, t2 && t2.len ? t2.fork() : t2).ldelim();
      }, g.prototype.decode = function(e3, t2) {
        return this.setup().decode(e3, t2);
      }, g.prototype.decodeDelimited = function(n2) {
        return n2 instanceof e2 || (n2 = e2.create(n2)), this.decode(n2, n2.uint32());
      }, g.prototype.verify = function(e3) {
        return this.setup().verify(e3);
      }, g.prototype.fromObject = function(e3) {
        return this.setup().fromObject(e3);
      }, g.prototype.toObject = function(e3, t2) {
        return this.setup().toObject(e3, t2);
      }, g.d = function(e3) {
        return function(n2) {
          c2.decorateType(n2, e3);
        };
      };
    }, { 12: 12, 13: 13, 14: 14, 15: 15, 16: 16, 20: 20, 21: 21, 23: 23, 25: 25, 27: 27, 33: 33, 37: 37, 40: 40, 41: 41, 42: 42 }], 36: [function(s, o, i) {
      function n(e2, t) {
        var s2 = 0, o2 = {};
        for (t |= 0; s2 < e2.length; ) o2[a2[s2 + t]] = e2[s2++];
        return o2;
      }
      var s = s(37), a2 = ["double", "float", "int32", "uint32", "sint32", "fixed32", "sfixed32", "int64", "uint64", "sint64", "fixed64", "sfixed64", "bool", "string", "bytes"];
      i.basic = n([1, 5, 0, 0, 0, 5, 5, 0, 0, 0, 1, 1, 0, 2, 2]), i.defaults = n([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, false, "", s.emptyArray, null]), i.long = n([0, 0, 0, 1, 1], 7), i.mapKey = n([0, 0, 0, 5, 5, 0, 0, 0, 1, 1, 0, 2], 2), i.packed = n([1, 5, 0, 0, 0, 5, 5, 0, 0, 0, 1, 1, 0]);
    }, { 37: 37 }], 37: [function(d2, n, t) {
      var c2 = n.exports = d2(39), s = d2(30), o = (c2.codegen = d2(3), c2.fetch = d2(5), c2.path = d2(8), c2.fs = c2.inquire("fs"), c2.toArray = function(e2) {
        if (e2) {
          for (var t2 = Object.keys(e2), s2 = Array(t2.length), n2 = 0; n2 < t2.length; ) s2[n2] = e2[t2[n2++]];
          return s2;
        }
        return [];
      }, c2.toObject = function(s2) {
        for (var t2 = {}, o2 = 0; o2 < s2.length; ) {
          var i2 = s2[o2++], a2 = s2[o2++];
          a2 !== _ && (t2[i2] = a2);
        }
        return t2;
      }, /\\/g), i = /"/g, m = (c2.isReserved = function(e2) {
        return /^(?:do|if|in|for|let|new|try|var|case|else|enum|eval|false|null|this|true|void|with|break|catch|class|const|super|throw|while|yield|delete|export|import|public|return|static|switch|typeof|default|extends|finally|package|private|continue|debugger|function|arguments|interface|protected|implements|instanceof)$/.test(e2);
      }, c2.safeProp = function(e2) {
        return !/^[$\w_]+$/.test(e2) || c2.isReserved(e2) ? '["' + e2.replace(o, "\\\\").replace(i, '\\"') + '"]' : "." + e2;
      }, c2.ucFirst = function(e2) {
        return (e2[0] || "").toUpperCase() + e2.substring(1);
      }, /_([a-z])/g), p = (c2.camelCase = function(e2) {
        return e2.substring(0, 1) + e2.substring(1).replace(m, function(e3, t2) {
          return t2.toUpperCase();
        });
      }, c2.compareFieldsById = function(e2, t2) {
        return e2.id - t2.id;
      }, c2.decorateType = function(e2, t2) {
        return e2.$type ? (t2 && e2.$type.name !== t2 && (c2.decorateRoot.remove(e2.$type), e2.$type.name = t2, c2.decorateRoot.add(e2.$type)), e2.$type) : (t2 = new (l = l || d2(35))(t2 || e2.name), c2.decorateRoot.add(t2), t2.ctor = e2, Object.defineProperty(e2, "$type", { value: t2, enumerable: false }), Object.defineProperty(e2.prototype, "$type", { value: t2, enumerable: false }), t2);
      }, 0), l, E;
      c2.decorateEnum = function(e2) {
        var t2;
        return e2.$type || (t2 = new (E = E || d2(15))("Enum" + p++, e2), c2.decorateRoot.add(t2), Object.defineProperty(e2, "$type", { value: t2, enumerable: false }), t2);
      }, c2.setProperty = function(e2, t2, s2) {
        if ("object" != typeof e2) throw TypeError("dst must be an object");
        if (t2) return (function a2(s3, o2, i2) {
          var t3 = o2.shift();
          return "__proto__" !== t3 && "prototype" !== t3 && (0 < o2.length ? s3[t3] = a2(s3[t3] || {}, o2, i2) : ((o2 = s3[t3]) && (i2 = [].concat(o2).concat(i2)), s3[t3] = i2)), s3;
        })(e2, t2 = t2.split("."), s2);
        throw TypeError("path must be specified");
      }, Object.defineProperty(c2, "decorateRoot", { get: function() {
        return s.decorated || (s.decorated = new (d2(29))());
      } });
    }, { 15: 15, 29: 29, 3: 3, 30: 30, 35: 35, 39: 39, 5: 5, 8: 8 }], 38: [function(a2, t, i) {
      function d2(e3, t2) {
        this.lo = e3 >>> 0, this.hi = t2 >>> 0;
      }
      t.exports = d2;
      var e2 = a2(39), r = d2.zero = new d2(0, 0), n = (r.toNumber = function() {
        return 0;
      }, r.zzEncode = r.zzDecode = function() {
        return this;
      }, r.length = function() {
        return 1;
      }, d2.zeroHash = "\0\0\0\0\0\0\0\0", d2.fromNumber = function(e3) {
        var s, o;
        return 0 === e3 ? r : (o = (e3 = (s = 0 > e3) ? -e3 : e3) >>> 0, e3 = (e3 - o) / 4294967296 >>> 0, s && (e3 = ~e3 >>> 0, o = ~o >>> 0, 4294967295 < ++o && (o = 0, 4294967295 < ++e3 && (e3 = 0))), new d2(o, e3));
      }, d2.from = function(n2) {
        if ("number" == typeof n2) return d2.fromNumber(n2);
        if (e2.isString(n2)) {
          if (!e2.Long) return d2.fromNumber(parseInt(n2, 10));
          n2 = e2.Long.fromString(n2);
        }
        return n2.low || n2.high ? new d2(n2.low >>> 0, n2.high >>> 0) : r;
      }, d2.prototype.toNumber = function(e3) {
        var n2;
        return !e3 && this.hi >>> 31 ? (e3 = 1 + ~this.lo >>> 0, n2 = ~this.hi >>> 0, -(e3 + 4294967296 * (n2 = e3 ? n2 : n2 + 1 >>> 0))) : this.lo + 4294967296 * this.hi;
      }, d2.prototype.toLong = function(n2) {
        return e2.Long ? new e2.Long(0 | this.lo, 0 | this.hi, !!n2) : { low: 0 | this.lo, high: 0 | this.hi, unsigned: !!n2 };
      }, String.prototype.charCodeAt);
      d2.fromHash = function(e3) {
        return "\0\0\0\0\0\0\0\0" === e3 ? r : new d2((n.call(e3, 0) | n.call(e3, 1) << 8 | n.call(e3, 2) << 16 | n.call(e3, 3) << 24) >>> 0, (n.call(e3, 4) | n.call(e3, 5) << 8 | n.call(e3, 6) << 16 | n.call(e3, 7) << 24) >>> 0);
      }, d2.prototype.toHash = function() {
        return c(255 & this.lo, 255 & this.lo >>> 8, 255 & this.lo >>> 16, this.lo >>> 24, 255 & this.hi, 255 & this.hi >>> 8, 255 & this.hi >>> 16, this.hi >>> 24);
      }, d2.prototype.zzEncode = function() {
        var e3 = this.hi >> 31;
        return this.hi = ((this.hi << 1 | this.lo >>> 31) ^ e3) >>> 0, this.lo = (this.lo << 1 ^ e3) >>> 0, this;
      }, d2.prototype.zzDecode = function() {
        var e3 = -(1 & this.lo);
        return this.lo = ((this.lo >>> 1 | this.hi << 31) ^ e3) >>> 0, this.hi = (this.hi >>> 1 ^ e3) >>> 0, this;
      }, d2.prototype.length = function() {
        var e3 = this.lo, t2 = (this.lo >>> 28 | this.hi << 4) >>> 0, s = this.hi >>> 24;
        return 0 == s ? 0 == t2 ? 16384 > e3 ? 128 > e3 ? 1 : 2 : 2097152 > e3 ? 3 : 4 : 16384 > t2 ? 128 > t2 ? 5 : 6 : 2097152 > t2 ? 7 : 8 : 128 > s ? 9 : 10;
      };
    }, { 39: 39 }], 39: [function(o, t, i) {
      function a2(s2, t2, o2) {
        for (var n = Object.keys(t2), i2 = 0; i2 < n.length; ++i2) s2[n[i2]] !== _ && o2 || (s2[n[i2]] = t2[n[i2]]);
        return s2;
      }
      function e2(e3) {
        function s2(e4, t2) {
          return this instanceof s2 ? void (Object.defineProperty(this, "message", { get: function() {
            return e4;
          } }), Error.captureStackTrace ? Error.captureStackTrace(this, s2) : Object.defineProperty(this, "stack", { value: Error().stack || "" }), t2 && a2(this, t2)) : new s2(e4, t2);
        }
        return s2.prototype = Object.create(Error.prototype, { constructor: { value: s2, writable: true, enumerable: false, configurable: true }, name: { get: function() {
          return e3;
        }, set: _, enumerable: false, configurable: true }, toString: { value: function() {
          return this.name + ": " + this.message;
        }, writable: true, enumerable: false, configurable: true } }), s2;
      }
      var s = i;
      s.asPromise = o(1), s.base64 = o(2), s.EventEmitter = o(4), s.float = o(6), s.inquire = o(7), s.utf8 = o(10), s.pool = o(9), s.LongBits = o(38), s.isNode = !!("undefined" != typeof global && global && global.process && global.process.versions && global.process.versions.node), s.global = s.isNode && global || "undefined" != typeof window && window || "undefined" != typeof self && self || this, s.emptyArray = Object.freeze ? Object.freeze([]) : [], s.emptyObject = Object.freeze ? Object.freeze({}) : {}, s.isInteger = Number.isInteger || function(e3) {
        return "number" == typeof e3 && isFinite(e3) && d(e3) === e3;
      }, s.isString = function(e3) {
        return "string" == typeof e3 || e3 instanceof String;
      }, s.isObject = function(e3) {
        return e3 && "object" == typeof e3;
      }, s.isset = s.isSet = function(e3, t2) {
        var s2 = e3[t2];
        return null != s2 && e3.hasOwnProperty(t2) && ("object" != typeof s2 || 0 < (Array.isArray(s2) ? s2 : Object.keys(s2)).length);
      }, s.Buffer = (function() {
        try {
          var e3 = s.inquire("buffer").Buffer;
          return e3.prototype.utf8Write ? e3 : null;
        } catch (e4) {
          return null;
        }
      })(), s.y = null, s.w = null, s.newBuffer = function(e3) {
        return "number" == typeof e3 ? s.Buffer ? s.w(e3) : new s.Array(e3) : s.Buffer ? s.y(e3) : "undefined" == typeof Uint8Array ? e3 : new Uint8Array(e3);
      }, s.Array = "undefined" == typeof Uint8Array ? Array : Uint8Array, s.Long = s.global.dcodeIO && s.global.dcodeIO.Long || s.global.Long || s.inquire("long"), s.key2Re = /^true|false|0|1$/, s.key32Re = /^-?(?:0|[1-9][0-9]*)$/, s.key64Re = /^(?:[\\x00-\\xff]{8}|-?(?:0|[1-9][0-9]*))$/, s.longToHash = function(e3) {
        return e3 ? s.LongBits.from(e3).toHash() : s.LongBits.zeroHash;
      }, s.longFromHash = function(e3, n) {
        return e3 = s.LongBits.fromHash(e3), s.Long ? s.Long.fromBits(e3.lo, e3.hi, n) : e3.toNumber(!!n);
      }, s.merge = a2, s.lcFirst = function(e3) {
        return (e3[0] || "").toLowerCase() + e3.substring(1);
      }, s.newError = e2, s.ProtocolError = e2("ProtocolError"), s.oneOfGetter = function(e3) {
        for (var s2 = {}, t2 = 0; t2 < e3.length; ++t2) s2[e3[t2]] = 1;
        return function() {
          for (var e4 = Object.keys(this), t3 = e4.length - 1; -1 < t3; --t3) if (1 === s2[e4[t3]] && this[e4[t3]] !== _ && null !== this[e4[t3]]) return e4[t3];
        };
      }, s.oneOfSetter = function(e3) {
        return function(n) {
          for (var t2 = 0; t2 < e3.length; ++t2) e3[t2] !== n && delete this[e3[t2]];
        };
      }, s.toJSONOptions = { longs: String, enums: String, bytes: String, json: true }, s.u = function() {
        var e3 = s.Buffer;
        e3 ? (s.y = e3.from !== Uint8Array.from && e3.from || function(n, t2) {
          return new e3(n, t2);
        }, s.w = e3.allocUnsafe || function(n) {
          return new e3(n);
        }) : s.y = s.w = null;
      };
    }, { 1: 1, 10: 10, 2: 2, 38: 38, 4: 4, 6: 6, 7: 7, 9: 9 }], 40: [function(e2, t, s) {
      function d2(e3, t2) {
        return e3.name + ": " + t2 + (e3.repeated && "array" !== t2 ? "[]" : e3.map && "object" !== t2 ? "{k:" + e3.keyType + "}" : "") + " expected";
      }
      function n(o, t2, i, n2) {
        if (!t2.resolvedType) switch (t2.type) {
          case "int32":
          case "uint32":
          case "sint32":
          case "fixed32":
          case "sfixed32":
            o("if(!util.isInteger(%s))", n2)("return%j", d2(t2, "integer"));
            break;
          case "int64":
          case "uint64":
          case "sint64":
          case "fixed64":
          case "sfixed64":
            o("if(!util.isInteger(%s)&&!(%s&&util.isInteger(%s.low)&&util.isInteger(%s.high)))", n2, n2, n2, n2)("return%j", d2(t2, "integer|Long"));
            break;
          case "float":
          case "double":
            o('if(typeof %s!=="number")', n2)("return%j", d2(t2, "number"));
            break;
          case "bool":
            o('if(typeof %s!=="boolean")', n2)("return%j", d2(t2, "boolean"));
            break;
          case "string":
            o("if(!util.isString(%s))", n2)("return%j", d2(t2, "string"));
            break;
          case "bytes":
            o('if(!(%s&&typeof %s.length==="number"||util.isString(%s)))', n2, n2, n2)("return%j", d2(t2, "buffer"));
        }
        else if (t2.resolvedType instanceof a2) {
          o("switch(%s){", n2)("default:")("return%j", d2(t2, "enum value"));
          for (var r = Object.keys(t2.resolvedType.values), e3 = 0; e3 < r.length; ++e3) o("case %i:", t2.resolvedType.values[r[e3]]);
          o("break")("}");
        } else o("{")("var e=types[%i].verify(%s);", i, n2)("if(e)")("return%j+e", t2.name + ".")("}");
        return o;
      }
      t.exports = function(a3) {
        var t2 = c2.codegen(["m"], a3.name + "$verify")('if(typeof m!=="object"||m===null)')("return%j", "object expected"), i = a3.oneofsArray, m = {};
        i.length && t2("var p={}");
        for (var r = 0; r < a3.fieldsArray.length; ++r) {
          var p = a3.e[r].resolve(), l = "m" + c2.safeProp(p.name), E;
          p.optional && t2("if(%s!=null&&m.hasOwnProperty(%j)){", l, p.name), p.map ? (t2("if(!util.isObject(%s))", l)("return%j", d2(p, "object"))("var k=Object.keys(%s)", l)("for(var i=0;i<k.length;++i){"), (function(e3, t3, s2) {
            switch (t3.keyType) {
              case "int32":
              case "uint32":
              case "sint32":
              case "fixed32":
              case "sfixed32":
                e3("if(!util.key32Re.test(%s))", s2)("return%j", d2(t3, "integer key"));
                break;
              case "int64":
              case "uint64":
              case "sint64":
              case "fixed64":
              case "sfixed64":
                e3("if(!util.key64Re.test(%s))", s2)("return%j", d2(t3, "integer|Long key"));
                break;
              case "bool":
                e3("if(!util.key2Re.test(%s))", s2)("return%j", d2(t3, "boolean key"));
            }
          })(t2, p, "k[i]"), n(t2, p, r, l + "[k[i]]")("}")) : p.repeated ? (t2("if(!Array.isArray(%s))", l)("return%j", d2(p, "array"))("for(var i=0;i<%s.length;++i){", l), n(t2, p, r, l + "[i]")("}")) : (p.partOf && (E = c2.safeProp(p.partOf.name), 1 === m[p.partOf.name] && t2("if(p%s===1)", E)("return%j", p.partOf.name + ": multiple values"), m[p.partOf.name] = 1, t2("p%s=1", E)), n(t2, p, r, l)), p.optional && t2("}");
        }
        return t2("return null");
      };
      var a2 = e2(15), c2 = e2(37);
    }, { 15: 15, 37: 37 }], 41: [function(e2, t, s) {
      var a2 = e2(21);
      s[".google.protobuf.Any"] = { fromObject: function(e3) {
        if (e3 && e3["@type"]) {
          var t2 = e3["@type"].substring(1 + e3["@type"].lastIndexOf("/")), t2 = this.lookup(t2), s2;
          if (t2) return ~(s2 = "." == (e3["@type"][0] || "") ? e3["@type"].slice(1) : e3["@type"]).indexOf("/") || (s2 = "/" + s2), this.create({ type_url: s2, value: t2.encode(t2.fromObject(e3)).finish() });
        }
        return this.fromObject(e3);
      }, toObject: function(o, d2) {
        var i = "", c2 = "", m, p;
        return d2 && d2.json && o.type_url && o.value && (c2 = o.type_url.substring(1 + o.type_url.lastIndexOf("/")), i = o.type_url.substring(0, 1 + o.type_url.lastIndexOf("/")), (m = this.lookup(c2)) && (o = m.decode(o.value))), !(o instanceof this.ctor) && o instanceof a2 ? (m = o.$type.toObject(o, d2), p = "." === o.$type.fullName[0] ? o.$type.fullName.slice(1) : o.$type.fullName, m["@type"] = c2 = (i = "" === i ? "type.googleapis.com/" : i) + p, m) : this.toObject(o, d2);
      } };
    }, { 21: 21 }], 42: [function(m, t, i) {
      function E(e3, t2, s2) {
        this.fn = e3, this.len = t2, this.next = _, this.val = s2;
      }
      function n() {
      }
      function g(e3) {
        this.head = e3.head, this.tail = e3.tail, this.len = e3.len, this.next = e3.states;
      }
      function a2() {
        this.len = 0, this.head = new E(n, 0, 0), this.tail = this.head, this.states = null;
      }
      function c2() {
        return C.Buffer ? function() {
          return (a2.create = function() {
            return new u();
          })();
        } : function() {
          return new a2();
        };
      }
      function l(e3, t2, s2) {
        t2[s2] = 255 & e3;
      }
      function d2(e3, t2) {
        this.len = e3, this.next = _, this.val = t2;
      }
      function p(e3, t2, s2) {
        for (; e3.hi; ) t2[s2++] = 128 | 127 & e3.lo, e3.lo = (e3.lo >>> 7 | e3.hi << 25) >>> 0, e3.hi >>>= 7;
        for (; 127 < e3.lo; ) t2[s2++] = 128 | 127 & e3.lo, e3.lo >>>= 7;
        t2[s2++] = e3.lo;
      }
      function T(e3, t2, s2) {
        t2[s2] = 255 & e3, t2[s2 + 1] = 255 & e3 >>> 8, t2[s2 + 2] = 255 & e3 >>> 16, t2[s2 + 3] = e3 >>> 24;
      }
      t.exports = a2;
      var C = m(39), e2 = C.LongBits, s = C.base64, o = C.utf8, u;
      a2.create = c2(), a2.alloc = function(e3) {
        return new C.Array(e3);
      }, C.Array !== Array && (a2.alloc = C.pool(a2.alloc, C.Array.prototype.subarray)), a2.prototype.g = function(e3, t2, s2) {
        return this.tail = this.tail.next = new E(e3, t2, s2), this.len += t2, this;
      }, (d2.prototype = Object.create(E.prototype)).fn = function(e3, s2, o2) {
        for (; 127 < e3; ) s2[o2++] = 128 | 127 & e3, e3 >>>= 7;
        s2[o2] = e3;
      }, a2.prototype.uint32 = function(e3) {
        return this.len += (this.tail = this.tail.next = new d2(128 > (e3 >>>= 0) ? 1 : 16384 > e3 ? 2 : 2097152 > e3 ? 3 : 268435456 > e3 ? 4 : 5, e3)).len, this;
      }, a2.prototype.int32 = function(n2) {
        return 0 > n2 ? this.g(p, 10, e2.fromNumber(n2)) : this.uint32(n2);
      }, a2.prototype.sint32 = function(e3) {
        return this.uint32((e3 << 1 ^ e3 >> 31) >>> 0);
      }, a2.prototype.int64 = a2.prototype.uint64 = function(n2) {
        return n2 = e2.from(n2), this.g(p, n2.length(), n2);
      }, a2.prototype.sint64 = function(n2) {
        return n2 = e2.from(n2).zzEncode(), this.g(p, n2.length(), n2);
      }, a2.prototype.bool = function(e3) {
        return this.g(l, 1, e3 ? 1 : 0);
      }, a2.prototype.sfixed32 = a2.prototype.fixed32 = function(e3) {
        return this.g(T, 4, e3 >>> 0);
      }, a2.prototype.sfixed64 = a2.prototype.fixed64 = function(n2) {
        return n2 = e2.from(n2), this.g(T, 4, n2.lo).g(T, 4, n2.hi);
      }, a2.prototype.float = function(e3) {
        return this.g(C.float.writeFloatLE, 4, e3);
      }, a2.prototype.double = function(e3) {
        return this.g(C.float.writeDoubleLE, 8, e3);
      };
      var S = C.Array.prototype.set ? function(e3, t2, s2) {
        t2.set(e3, s2);
      } : function(e3, t2, s2) {
        for (var n2 = 0; n2 < e3.length; ++n2) t2[s2 + n2] = e3[n2];
      };
      a2.prototype.bytes = function(e3) {
        var o2 = e3.length >>> 0, r;
        return o2 ? (C.isString(e3) && (r = a2.alloc(o2 = s.length(e3)), s.decode(e3, r, 0), e3 = r), this.uint32(o2).g(S, o2, e3)) : this.g(l, 1, 0);
      }, a2.prototype.string = function(e3) {
        var t2 = o.length(e3);
        return t2 ? this.uint32(t2).g(o.write, t2, e3) : this.g(l, 1, 0);
      }, a2.prototype.fork = function() {
        return this.states = new g(this), this.head = this.tail = new E(n, 0, 0), this.len = 0, this;
      }, a2.prototype.reset = function() {
        return this.states ? (this.head = this.states.head, this.tail = this.states.tail, this.len = this.states.len, this.states = this.states.next) : (this.head = this.tail = new E(n, 0, 0), this.len = 0), this;
      }, a2.prototype.ldelim = function() {
        var e3 = this.head, t2 = this.tail, s2 = this.len;
        return this.reset().uint32(s2), s2 && (this.tail.next = e3.next, this.tail = t2, this.len += s2), this;
      }, a2.prototype.finish = function() {
        for (var e3 = this.head.next, s2 = this.constructor.alloc(this.len), o2 = 0; e3; ) e3.fn(e3.val, s2, o2), o2 += e3.len, e3 = e3.next;
        return s2;
      }, a2.u = function(e3) {
        u = e3, a2.create = c2(), u.u();
      };
    }, { 39: 39 }], 43: [function(a2, t, i) {
      function n() {
        o.call(this);
      }
      function s(e2, t2, s2) {
        40 > e2.length ? r.utf8.write(e2, t2, s2) : t2.utf8Write ? t2.utf8Write(e2, s2) : t2.write(e2, s2);
      }
      t.exports = n;
      var o = a2(42), r = ((n.prototype = Object.create(o.prototype)).constructor = n, a2(39));
      n.u = function() {
        n.alloc = r.w, n.writeBytesBuffer = r.Buffer && r.Buffer.prototype instanceof Uint8Array && "set" === r.Buffer.prototype.set.name ? function(e2, t2, s2) {
          t2.set(e2, s2);
        } : function(e2, t2, s2) {
          if (e2.copy) e2.copy(t2, s2, 0, e2.length);
          else for (var o2 = 0; o2 < e2.length; ) t2[s2++] = e2[o2++];
        };
      }, n.prototype.bytes = function(e2) {
        var s2 = (e2 = r.isString(e2) ? r.y(e2, "base64") : e2).length >>> 0;
        return this.uint32(s2), s2 && this.g(n.writeBytesBuffer, s2, e2), this;
      }, n.prototype.string = function(e2) {
        var t2 = r.Buffer.byteLength(e2);
        return this.uint32(t2), t2 && this.g(s, t2, e2), this;
      }, n.u();
    }, { 39: 39, 42: 42 }] }, {}, [19]);
  })();
  var $protobuf = { ...JProtobuf };
  var $root = ($protobuf.roots["default"] || ($protobuf.roots["default"] = new $protobuf.Root())).addJSON({ codec: { nested: { ConnectMsgBody: { fields: { protoId: { type: "string", id: 1 }, sdkVersion: { type: "string", id: 2 }, appkey: { type: "string", id: 3 }, token: { type: "string", id: 4 }, deviceId: { type: "string", id: 5 }, platform: { type: "string", id: 6 }, deviceCompany: { type: "string", id: 7 }, deviceModel: { type: "string", id: 8 }, deviceOsVersion: { type: "string", id: 9 }, pushToken: { type: "string", id: 10 }, networkId: { type: "string", id: 11 }, ispNum: { type: "string", id: 12 }, clientIp: { type: "string", id: 13 }, packageName: { type: "string", id: 14 }, pushChannel: { type: "string", id: 15 }, ext: { type: "string", id: 16 }, clientSession: { type: "string", id: 17 } } }, ConnectAckMsgBody: { fields: { code: { type: "int32", id: 1 }, userId: { type: "string", id: 2 }, session: { type: "string", id: 3 }, timestamp: { type: "int64", id: 4 }, ext: { type: "string", id: 5 }, mentionClearType: { type: "int32", id: 8 } } }, DisconnectMsgBody: { fields: { code: { type: "int32", id: 1 }, timestamp: { type: "int64", id: 2 }, ext: { type: "string", id: 3 } } }, PublishMsgBody: { fields: { index: { type: "int32", id: 1 }, topic: { type: "string", id: 2 }, targetId: { type: "string", id: 3 }, timestamp: { type: "int64", id: 4 }, data: { type: "bytes", id: 5 } } }, PublishAckMsgBody: { fields: { index: { type: "int32", id: 1 }, code: { type: "int32", id: 2 }, msgId: { type: "string", id: 3 }, timestamp: { type: "int64", id: 4 }, msgIndex: { type: "int64", id: 5 }, memberCount: { type: "int32", id: 6 }, clientMsgId: { type: "string", id: 7 }, modifiedMsg: { type: "DownMsg", id: 8 } } }, QueryMsgBody: { fields: { index: { type: "int32", id: 1 }, topic: { type: "string", id: 2 }, targetId: { type: "string", id: 3 }, timestamp: { type: "int64", id: 4 }, data: { type: "bytes", id: 5 } } }, QueryAckMsgBody: { fields: { index: { type: "int32", id: 1 }, code: { type: "int32", id: 2 }, timestamp: { type: "int64", id: 3 }, data: { type: "bytes", id: 4 } } }, QueryConfirmMsgBody: { fields: { index: { type: "int32", id: 1 } } }, ImWebsocketMsg: { oneofs: { testof: { oneof: ["connectMsgBody", "ConnectAckMsgBody", "disconnectMsgBody", "publishMsgBody", "pubAckMsgBody", "qryMsgBody", "qryAckMsgBody", "qryConfirmMsgBody"] } }, fields: { version: { type: "int32", id: 1 }, cmd: { type: "int32", id: 2 }, qos: { type: "int32", id: 3 }, payload: { type: "bytes", id: 4 }, connectMsgBody: { type: "ConnectMsgBody", id: 11 }, ConnectAckMsgBody: { type: "ConnectAckMsgBody", id: 12 }, disconnectMsgBody: { type: "DisconnectMsgBody", id: 13 }, publishMsgBody: { type: "PublishMsgBody", id: 14 }, pubAckMsgBody: { type: "PublishAckMsgBody", id: 15 }, qryMsgBody: { type: "QueryMsgBody", id: 16 }, qryAckMsgBody: { type: "QueryAckMsgBody", id: 17 }, qryConfirmMsgBody: { type: "QueryConfirmMsgBody", id: 18 } } }, ChannelType: { values: { Private: 1, Group: 2, Chatroom: 3, System: 4 } }, PushLevel: { values: { DefaultPuhsLevel: 0, IgnoreSpeedControl: 1, IgnoreUndisturb: 2 } }, PushData: { fields: { title: { type: "string", id: 1 }, pushId: { type: "string", id: 2 }, pushText: { type: "string", id: 3 }, pushExtraData: { type: "string", id: 4 }, pushLevel: { type: "PushLevel", id: 5 }, isVoip: { type: "bool", id: 6 }, jPushOptions: { type: "string", id: 7 } } }, QryHisMsgsReq: { fields: { converId: { type: "string", id: 1 }, type: { type: "ChannelType", id: 2 }, startTime: { type: "int64", id: 3 }, count: { type: "int32", id: 4 }, order: { type: "int32", id: 5 }, msgTypes: { rule: "repeated", type: "string", id: 6 } } }, DownMsgSet: { fields: { msgs: { rule: "repeated", type: "DownMsg", id: 1 }, syncTime: { type: "int64", id: 2 }, isFinished: { type: "bool", id: 3 }, targetUserInfo: { type: "UserInfo", id: 4 }, groupInfo: { type: "GroupInfo", id: 5 } } }, UpMsg: { fields: { msgType: { type: "string", id: 1 }, msgContent: { type: "bytes", id: 2 }, flags: { type: "int32", id: 3 }, clientUid: { type: "string", id: 4 }, pushData: { type: "PushData", id: 5 }, mentionInfo: { type: "MentionInfo", id: 6 }, referMsg: { type: "DownMsg", id: 7 }, toUserIds: { rule: "repeated", type: "string", id: 8 }, mergedMsgs: { type: "MergedMsgs", id: 9 }, SearchText: { type: "string", id: 10 }, lifeTime: { type: "int64", id: 11 }, lifeTimeAfterRead: { type: "int64", id: 12 }, subChannel: { type: "string", id: 13 }, msgTime: { type: "int64", id: 51 } } }, MentionInfo: { fields: { mentionType: { type: "MentionType", id: 1 }, targetUsers: { rule: "repeated", type: "UserInfo", id: 2 } } }, MentionType: { values: { MentionDefault: 0, MentionAll: 1, MentionSomeone: 2 } }, DownMsg: { fields: { targetId: { type: "string", id: 1 }, type: { type: "ChannelType", id: 2 }, msgType: { type: "string", id: 3 }, senderId: { type: "string", id: 4 }, msgId: { type: "string", id: 5 }, msgIndex: { type: "int64", id: 6 }, msgContent: { type: "bytes", id: 7 }, msgTime: { type: "int64", id: 8 }, flags: { type: "int32", id: 9 }, isSend: { type: "bool", id: 10 }, platform: { type: "string", id: 11 }, clientUid: { type: "string", id: 12 }, pushData: { type: "PushData", id: 13 }, mentionInfo: { type: "MentionInfo", id: 14 }, isRead: { type: "bool", id: 15 }, referMsg: { type: "DownMsg", id: 16 }, targetUserInfo: { type: "UserInfo", id: 17 }, groupInfo: { type: "GroupInfo", id: 18 }, mergedMsgs: { type: "MergedMsgs", id: 19 }, undisturbType: { type: "int32", id: 20 }, memberCount: { type: "int32", id: 21 }, readCount: { type: "int32", id: 22 }, unreadIndex: { type: "int64", id: 23 }, msgItems: { rule: "repeated", type: "StreamMsgItem", id: 24 }, msgExtSet: { rule: "repeated", type: "MsgExtItem", id: 25 }, msgExts: { rule: "repeated", type: "MsgExtItem", id: 26 }, converTags: { rule: "repeated", type: "ConverTag", id: 27 }, searchText: { type: "string", id: 29 }, grpMemberInfo: { type: "GrpMemberInfo", id: 30 }, destroyTime: { type: "int64", id: 31 }, lifeTimeAfterRead: { type: "int64", id: 32 }, isDelete: { type: "bool", id: 33 }, subChannel: { type: "string", id: 34 }, toUserIds: { rule: "repeated", type: "string", id: 35 }, readTime: { type: "int64", id: 36 }, friendInfo: { type: "FriendInfo", id: 37 }, senderInfo: { type: "UserInfo", id: 38 } } }, FriendInfo: { fields: { friendId: { type: "string", id: 1 }, isFriend: { type: "bool", id: 2 }, friendDisplayName: { type: "string", id: 3 }, updatedTime: { type: "int64", id: 4 } } }, GrpMemberInfo: { fields: { grpDisplayName: { type: "string", id: 1 }, extFields: { rule: "repeated", type: "KvItem", id: 2 }, updatedTime: { type: "int64", id: 3 } } }, StreamMsgItem: { fields: { event: { type: "StreamEvent", id: 1 }, subSeq: { type: "int64", id: 2 }, partialContent: { type: "bytes", id: 3 } } }, StreamDownMsg: { fields: { targetId: { type: "string", id: 1 }, channelType: { type: "ChannelType", id: 2 }, msgId: { type: "string", id: 3 }, msgItems: { rule: "repeated", type: "StreamMsgItem", id: 4 } } }, StreamEvent: { values: { DefaultStreamEvent: 0, StreamMessage: 1, StreamComplete: 2 } }, MergedMsgs: { fields: { channelType: { type: "ChannelType", id: 1 }, userId: { type: "string", id: 2 }, targetId: { type: "string", id: 3 }, msgs: { rule: "repeated", type: "SimpleMsg", id: 4 } } }, GroupInfo: { fields: { groupId: { type: "string", id: 1 }, groupName: { type: "string", id: 2 }, groupPortrait: { type: "string", id: 3 }, isMute: { type: "int32", id: 4 }, extFields: { rule: "repeated", type: "KvItem", id: 5 }, updatedTime: { type: "int64", id: 6 } } }, KvItem: { fields: { key: { type: "string", id: 1 }, value: { type: "string", id: 2 } } }, UserIdReq: { fields: { userId: { type: "string", id: 1 } } }, UserInfo: { fields: { userId: { type: "string", id: 1 }, nickname: { type: "string", id: 2 }, userPortrait: { type: "string", id: 3 }, extFields: { rule: "repeated", type: "KvItem", id: 4 }, updatedTime: { type: "int64", id: 5 }, settings: { rule: "repeated", type: "KvItem", id: 6 }, statuses: { rule: "repeated", type: "KvItem", id: 7 }, userType: { type: "UserType", id: 8 } } }, UserType: { values: { User: 0, Bot: 1 } }, SyncConversationsReq: { fields: { startTime: { type: "int64", id: 1 }, count: { type: "int32", id: 2 } } }, QryConversationsReq: { fields: { startTime: { type: "int64", id: 1 }, count: { type: "int32", id: 2 }, order: { type: "int32", id: 3 }, targetId: { type: "string", id: 5 }, channelType: { type: "ChannelType", id: 6 }, tag: { type: "string", id: 7 }, exceptTag: { type: "string", id: 8 } } }, QryConversationsResp: { fields: { conversations: { rule: "repeated", type: "Conversation", id: 1 }, isFinished: { type: "bool", id: 2 } } }, ClearUnreadReq: { fields: { conversations: { rule: "repeated", type: "Conversation", id: 1 } } }, DelConversationReq: { fields: { conversations: { rule: "repeated", type: "Conversation", id: 1 } } }, ConversationsReq: { fields: { conversations: { rule: "repeated", type: "Conversation", id: 1 } } }, Conversation: { fields: { userId: { type: "string", id: 1 }, targetId: { type: "string", id: 2 }, channelType: { type: "ChannelType", id: 3 }, sortTime: { type: "int64", id: 4 }, unreadCount: { type: "int64", id: 5 }, msg: { type: "DownMsg", id: 6 }, latestReadIndex: { type: "int64", id: 7 }, mentions: { type: "Mentions", id: 8 }, isTop: { type: "int32", id: 9 }, topUpdatedTime: { type: "int64", id: 10 }, undisturbType: { type: "int32", id: 11 }, targetUserInfo: { type: "UserInfo", id: 12 }, groupInfo: { type: "GroupInfo", id: 13 }, syncTime: { type: "int64", id: 14 }, isDelete: { type: "int32", id: 15 }, latestUnreadIndex: { type: "int64", id: 16 }, unreadTag: { type: "int32", id: 17 }, latestReadMsgId: { type: "string", id: 18 }, latestReadMsgTime: { type: "int64", id: 19 }, converTags: { rule: "repeated", type: "ConverTag", id: 20 }, grpInfo: { type: "GrpMemberInfo", id: 21 }, friendInfo: { type: "FriendInfo", id: 22 } } }, Mentions: { fields: { isMentioned: { type: "bool", id: 1 }, mentionMsgCount: { type: "int32", id: 2 }, senders: { rule: "repeated", type: "UserInfo", id: 3 }, mentionMsgs: { rule: "repeated", type: "MentionMsg", id: 4 } } }, MentionMsg: { fields: { senderId: { type: "string", id: 1 }, msgId: { type: "string", id: 2 }, msgTime: { type: "int64", id: 3 }, mentionType: { type: "MentionType", id: 4 } } }, SyncMsgReq: { fields: { syncTime: { type: "int64", id: 1 }, containsSendBox: { type: "bool", id: 2 }, sendBoxSyncTime: { type: "int64", id: 3 }, chatroomId: { type: "string", id: 4 } } }, SyncChatroomReq: { fields: { chatroomId: { type: "string", id: 1 }, syncTime: { type: "int64", id: 2 }, count: { type: "int32", id: 3 } } }, SyncChatroomMsgResp: { fields: { msgs: { rule: "repeated", type: "DownMsg", id: 1 } } }, Notify: { fields: { type: { type: "NotifyType", id: 1 }, syncTime: { type: "int64", id: 2 }, chatroomId: { type: "string", id: 3 } } }, NotifyType: { values: { Default: 0, Msg: 1, ChatroomMsg: 2, ChatroomAtt: 3, ChatroomEvent: 4, ChatroomDestroy: 5 } }, RecallMsgReq: { fields: { targetId: { type: "string", id: 1 }, channelType: { type: "ChannelType", id: 2 }, msgId: { type: "string", id: 3 }, msgTime: { type: "int64", id: 4 }, exts: { rule: "repeated", type: "KvItem", id: 5 } } }, MarkReadReq: { fields: { targetId: { type: "string", id: 1 }, channelType: { type: "ChannelType", id: 2 }, msgs: { rule: "repeated", type: "SimpleMsg", id: 3 }, indexScopes: { rule: "repeated", type: "IndexScope", id: 4 } } }, SimpleMsg: { fields: { msgId: { type: "string", id: 1 }, msgTime: { type: "int64", id: 2 }, msgIndex: { type: "int64", id: 3 } } }, IndexScope: { fields: { startIndex: { type: "int64", id: 1 }, endIndex: { type: "int64", id: 2 } } }, ModifyMsgReq: { fields: { targetId: { type: "string", id: 1 }, channelType: { type: "ChannelType", id: 2 }, msgId: { type: "string", id: 3 }, msgTime: { type: "int64", id: 4 }, msgSeqNo: { type: "int64", id: 5 }, msgContent: { type: "bytes", id: 6 }, msgType: { type: "string", id: 7 } } }, CleanHisMsgReq: { fields: { targetId: { type: "string", id: 1 }, channelType: { type: "ChannelType", id: 2 }, cleanMsgTime: { type: "int64", id: 3 }, cleanScope: { type: "int32", id: 4 } } }, QryHisMsgByIdsReq: { fields: { targetId: { type: "string", id: 1 }, channelType: { type: "ChannelType", id: 2 }, msgIds: { rule: "repeated", type: "string", id: 3 } } }, ChatRoomReq: { fields: { chatId: { type: "string", id: 1 }, chatName: { type: "string", id: 2 }, isAutoCreate: { type: "bool", id: 3 } } }, QryTotalUnreadCountReq: { fields: { time: { type: "int64", id: 1 }, filter: { type: "ConverFilter", id: 2 } } }, ConverFilter: { fields: { channelTypes: { rule: "repeated", type: "ChannelType", id: 1 }, ignoreConvers: { rule: "repeated", type: "SimpleConversation", id: 2 }, tag: { type: "string", id: 4 } } }, SimpleConversation: { fields: { targetId: { type: "string", id: 1 }, channelType: { type: "ChannelType", id: 2 } } }, QryTotalUnreadCountResp: { fields: { totalCount: { type: "int64", id: 1 } } }, QryMentionMsgsReq: { fields: { targetId: { type: "string", id: 1 }, channelType: { type: "ChannelType", id: 2 }, startIndex: { type: "int64", id: 3 }, count: { type: "int32", id: 4 }, order: { type: "int32", id: 5 }, latestReadIndex: { type: "int64", id: 6 }, onlyUnread: { type: "bool", id: 8 } } }, QryMentionMsgsResp: { fields: { mentionMsgs: { rule: "repeated", type: "DownMsg", id: 1 }, isFinished: { type: "bool", id: 2 } } }, QMentionMsg: { fields: { mentionType: { type: "MentionType", id: 1 }, senderInfo: { type: "UserInfo", id: 2 }, msg: { type: "DownMsg", id: 3 } } }, QryUploadTokenResp: { oneofs: { ossOf: { oneof: ["qiniuCred", "preSignResp"] } }, fields: { ossType: { type: "OssType", id: 1 }, qiniuCred: { type: "QiniuCredResp", id: 11 }, preSignResp: { type: "PreSignResp", id: 12 } } }, PreSignResp: { fields: { url: { type: "string", id: 1 }, objKey: { type: "string", id: 2 }, policy: { type: "string", id: 3 }, signVersion: { type: "string", id: 4 }, credential: { type: "string", id: 5 }, date: { type: "string", id: 6 }, signature: { type: "string", id: 7 }, downloadUrl: { type: "string", id: 8 } } }, OssType: { values: { DefaultOss: 0, QiNiu: 1, S3: 2, Minio: 3, Oss: 4 } }, QiniuCredResp: { fields: { domain: { type: "string", id: 1 }, token: { type: "string", id: 2 } } }, QryUploadTokenReq: { fields: { fileType: { type: "FileType", id: 1 }, ext: { type: "string", id: 2 } } }, FileType: { values: { DefaultFileType: 0, Image: 1, Audio: 2, Video: 3, File: 4 } }, QryReadDetailReq: { fields: { targetId: { type: "string", id: 1 }, channelType: { type: "ChannelType", id: 2 }, msgId: { type: "string", id: 3 } } }, QryReadDetailResp: { fields: { readCount: { type: "int32", id: 1 }, memberCount: { type: "int32", id: 2 }, readMembers: { rule: "repeated", type: "MemberReadDetailItem", id: 3 }, unreadMembers: { rule: "repeated", type: "MemberReadDetailItem", id: 4 } } }, MemberReadDetailItem: { fields: { member: { type: "UserInfo", id: 1 }, time: { type: "int64", id: 2 } } }, QryMergedMsgsReq: { fields: { startTime: { type: "int64", id: 1 }, count: { type: "int32", id: 2 }, order: { type: "int32", id: 3 } } }, UndisturbConversReq: { fields: { userId: { type: "string", id: 1 }, items: { rule: "repeated", type: "UndisturbConverItem", id: 2 } } }, UndisturbConverItem: { fields: { targetId: { type: "string", id: 1 }, channelType: { type: "ChannelType", id: 2 }, undisturbType: { type: "int32", id: 3 } } }, QryTopConversReq: { fields: { startTime: { type: "int64", id: 1 }, sortType: { type: "TopConverSortType", id: 2 }, order: { type: "int32", id: 3 } } }, TopConverSortType: { values: { ByTopTime: 0, BySortTime: 1 } }, DelHisMsgsReq: { fields: { senderId: { type: "string", id: 1 }, targetId: { type: "string", id: 2 }, channelType: { type: "ChannelType", id: 3 }, msgs: { rule: "repeated", type: "SimpleMsg", id: 4 }, delScope: { type: "int32", id: 5 } } }, QryConverReq: { fields: { targetId: { type: "string", id: 1 }, channelType: { type: "ChannelType", id: 2 } } }, SyncChatroomAttResp: { fields: { atts: { rule: "repeated", type: "ChatAttItem", id: 1 } } }, ChatAtts: { fields: { chatId: { type: "string", id: 1 }, atts: { rule: "repeated", type: "ChatAttItem", id: 2 }, isComplete: { type: "bool", id: 3 }, isFinished: { type: "bool", id: 4 } } }, ChatAttItem: { fields: { key: { type: "string", id: 1 }, value: { type: "string", id: 2 }, attTime: { type: "int64", id: 3 }, userId: { type: "string", id: 4 }, optType: { type: "ChatAttOptType", id: 5 } } }, ChatAttOptType: { values: { ChatAttOpt_Default: 0, ChatAttOpt_Add: 1, ChatAttOpt_Del: 2 } }, UserUndisturb: { fields: { switch: { type: "bool", id: 1 }, timezone: { type: "string", id: 2 }, rules: { rule: "repeated", type: "UserUndisturbItem", id: 3 } } }, UserUndisturbItem: { fields: { start: { type: "string", id: 1 }, end: { type: "string", id: 2 } } }, Nil: { fields: {} }, ChatAttBatchReq: { fields: { atts: { rule: "repeated", type: "ChatAttReq", id: 1 } } }, ChatAttBatchResp: { fields: { attResps: { rule: "repeated", type: "ChatAttResp", id: 1 } } }, ChatAttReq: { fields: { key: { type: "string", id: 1 }, value: { type: "string", id: 2 }, isForce: { type: "bool", id: 3 }, isAutoDel: { type: "bool", id: 4 }, msg: { type: "UpMsg", id: 5 } } }, ChatAttResp: { fields: { key: { type: "string", id: 1 }, code: { type: "int32", id: 2 }, attTime: { type: "int64", id: 3 }, msgCode: { type: "int32", id: 11 }, msgId: { type: "string", id: 12 }, msgTime: { type: "int64", id: 13 }, msgSeq: { type: "int64", id: 14 } } }, QryFirstUnreadMsgReq: { fields: { targetId: { type: "string", id: 1 }, channelType: { type: "ChannelType", id: 2 } } }, ChrmEvent: { fields: { eventType: { type: "ChrmEventType", id: 1 }, chatId: { type: "string", id: 2 }, userId: { type: "string", id: 3 }, eventTime: { type: "int64", id: 4 } } }, ChrmEventType: { values: { Join: 0, Quit: 1, Kick: 2, Fallout: 3 } }, MsgExt: { fields: { targetId: { type: "string", id: 1 }, channelType: { type: "ChannelType", id: 2 }, msgId: { type: "string", id: 3 }, ext: { type: "MsgExtItem", id: 4 } } }, MsgExtItem: { fields: { key: { type: "string", id: 1 }, value: { type: "string", id: 2 }, timestamp: { type: "int64", id: 3 }, userInfo: { type: "UserInfo", id: 4 } } }, TagConvers: { fields: { tag: { type: "string", id: 1 }, tagName: { type: "string", id: 2 }, convers: { rule: "repeated", type: "SimpleConversation", id: 11 } } }, UserConverTags: { fields: { tags: { rule: "repeated", type: "ConverTag", id: 1 } } }, ConverTag: { fields: { tag: { type: "string", id: 1 }, tagName: { type: "string", id: 2 }, tagType: { type: "ConverTagType", id: 3 }, tagOrder: { type: "int32", id: 4 }, isAdd: { type: "bool", id: 5 } } }, ConverTagType: { values: { UserTag: 0, SystemTag: 1, GlobalTag: 2 } }, RtcRoomReq: { fields: { roomType: { type: "RtcRoomType", id: 1 }, roomId: { type: "string", id: 2 }, joinMember: { type: "RtcMember", id: 3 } } }, RtcRoomType: { values: { OneOne: 0, OneMore: 1 } }, RtcMember: { fields: { member: { type: "UserInfo", id: 1 }, rtcState: { type: "RtcState", id: 2 }, callTime: { type: "int64", id: 3 }, connectTime: { type: "int64", id: 4 }, hangupTime: { type: "int64", id: 5 }, inviter: { type: "UserInfo", id: 6 } } }, RtcState: { values: { RtcStateDefault: 0, RtcIncoming: 1, RtcOutgoing: 2, RtcConnecting: 3, RtcConnected: 4 } }, RtcRoom: { fields: { roomType: { type: "RtcRoomType", id: 1 }, roomId: { type: "string", id: 2 }, owner: { type: "UserInfo", id: 3 }, rtcChannel: { type: "RtcChannel", id: 4 }, rtcMediaType: { type: "RtcMediaType", id: 5 }, ext: { type: "string", id: 6 }, auth: { type: "RtcAuth", id: 7 }, attachedConver: { type: "ConverIndex", id: 8 }, members: { rule: "repeated", type: "RtcMember", id: 51 } } }, RtcInviteReq: { fields: { targetIds: { rule: "repeated", type: "string", id: 1 }, roomType: { type: "RtcRoomType", id: 2 }, roomId: { type: "string", id: 3 }, rtcChannel: { type: "RtcChannel", id: 4 }, rtcMediaType: { type: "RtcMediaType", id: 5 }, ext: { type: "string", id: 6 }, attachedConver: { type: "ConverIndex", id: 7 } } }, ConverIndex: { fields: { targetId: { type: "string", id: 1 }, channelType: { type: "ChannelType", id: 2 }, subChannel: { type: "string", id: 3 } } }, RtcMediaType: { values: { RtcAudio: 0, RtcVideo: 1 } }, InviteType: { values: { RtcInvite: 0, RtcAccept: 1, RtcHangup: 2 } }, RtcInviteEvent: { fields: { inviteType: { type: "InviteType", id: 1 }, user: { type: "UserInfo", id: 2 }, room: { type: "RtcRoom", id: 3 }, targetUsers: { rule: "repeated", type: "UserInfo", id: 4 } } }, RtcAnswerReq: { fields: { targetId: { type: "string", id: 1 }, roomId: { type: "string", id: 2 } } }, RtcChannel: { values: { Zego: 0 } }, RtcAuth: { fields: { zegoAuth: { type: "ZegoAuth", id: 1 } } }, ZegoAuth: { fields: { token: { type: "string", id: 1 } } }, RtcRoomEvent: { fields: { roomEventType: { type: "RtcRoomEventType", id: 1 }, members: { rule: "repeated", type: "RtcMember", id: 2 }, room: { type: "RtcRoom", id: 3 }, reason: { type: "RtcRoomQuitReason", id: 4 }, eventTime: { type: "int64", id: 5 } } }, RtcRoomEventType: { values: { DefaultRtcRoomEvent: 0, RtcJoin: 1, RtcQuit: 2, RtcDestroy: 3, RtcStateChg: 4 } }, RtcRoomQuitReason: { values: { Active: 0, CallTimeout: 1, PingTimeout: 2 } }, TransReq: { fields: { items: { rule: "repeated", type: "TransItem", id: 1 }, targetLang: { type: "string", id: 2 }, sourceLang: { type: "string", id: 3 } } }, TransItem: { fields: { key: { type: "string", id: 1 }, content: { type: "string", id: 2 } } }, SetTopMsgReq: { fields: { targetId: { type: "string", id: 1 }, channelType: { type: "ChannelType", id: 2 }, msgId: { type: "string", id: 3 } } }, GetTopMsgReq: { fields: { targetId: { type: "string", id: 1 }, channelType: { type: "ChannelType", id: 2 } } }, TopMsg: { fields: { msg: { type: "DownMsg", id: 1 }, operator: { type: "UserInfo", id: 2 }, createdTime: { type: "int64", id: 3 } } }, FavoriteMsgIds: { fields: { items: { rule: "repeated", type: "FavoriteMsgIdItem", id: 1 } } }, FavoriteMsgIdItem: { fields: { senderId: { type: "string", id: 1 }, receiverId: { type: "string", id: 2 }, channelType: { type: "ChannelType", id: 3 }, msgId: { type: "string", id: 4 } } }, QryFavoriteMsgsReq: { fields: { limit: { type: "int64", id: 1 }, offset: { type: "string", id: 2 } } }, FavoriteMsgs: { fields: { items: { rule: "repeated", type: "FavoriteMsg", id: 1 }, offset: { type: "string", id: 2 } } }, FavoriteMsg: { fields: { msg: { type: "DownMsg", id: 1 }, createdTime: { type: "int64", id: 2 } } }, RegPushTokenReq: { fields: { deviceId: { type: "string", id: 1 }, platform: { type: "Platform", id: 2 }, pushChannel: { type: "PushChannel", id: 3 }, pushToken: { type: "string", id: 4 }, packageName: { type: "string", id: 5 } } }, Platform: { values: { DefaultPlatform: 0, Android: 1, iOS: 2, Web: 3, PC: 4 } }, PushChannel: { values: { DefaultChannel: 0, Apple: 1, Huawei: 2, Xiaomi: 3 } }, PushSwitch: { fields: { switch: { type: "int32", id: 1 } } }, SearchMsgsReq: { fields: { targetId: { type: "string", id: 1 }, channelType: { type: "ChannelType", id: 2 }, keyword: { type: "string", id: 3 }, count: { type: "int32", id: 4 } } }, BatchSearchMsgsResp: { fields: { items: { rule: "repeated", type: "SearchMsgsResp", id: 1 }, maxScore: { type: "double", id: 2 } } }, SearchMsgsResp: { fields: { targetId: { type: "string", id: 1 }, channelType: { type: "ChannelType", id: 2 }, items: { rule: "repeated", type: "SearchMsgItem", id: 3 }, maxScore: { type: "double", id: 4 } } }, SearchMsgItem: { fields: { highlightText: { type: "string", id: 1 }, msg: { type: "DownMsg", id: 2 }, score: { type: "double", id: 3 } } }, SubStreamMsgsReq: { fields: { subStreamMsgs: { rule: "repeated", type: "SubStream", id: 1 } } }, SubStream: { fields: { streamMsgId: { type: "string", id: 1 }, startSeq: { type: "int64", id: 2 } } }, UserIdsReq: { fields: { userIds: { rule: "repeated", type: "string", id: 1 } } }, UserStatusList: { fields: { items: { rule: "repeated", type: "UserStatus", id: 1 } } }, UserStatus: { fields: { userId: { type: "string", id: 1 }, onlineStatus: { type: "UserOnlineItem", id: 2 } } }, UserOnlineItem: { fields: { userId: { type: "string", id: 1 }, isOnline: { type: "bool", id: 2 } } } } } });
  function WebRequest() {
    let e = () => {
    }, t = (e2, t2) => {
      for (var n2 in e2) t2(e2[n2], n2, e2);
    }, n = (n2, s, o) => {
      s = s || {}, o = o || { success: e, fail: e, progress: e };
      let i = new XMLHttpRequest(), r = s.method || "GET";
      i.open(r, n2, true);
      let a = s.headers || {};
      t(a, (e2, t2) => {
        i.setRequestHeader(t2, e2);
      });
      let d = s.body || {}, c = () => /^(200|202)$/.test(i.status), m = s.timeout;
      return m && (i.timeout = m), i.onreadystatechange = function() {
        if (4 == i.readyState) {
          let { responseText: e2 } = i;
          e2 = e2 || "{}";
          let t2 = JSON.parse(e2);
          if (c()) o.success(t2, i);
          else {
            let { status: e3 } = i, n3 = { status: e3, result: t2 };
            o.fail(n3);
          }
        }
      }, i.upload.onprogress = function(e2) {
        e2.lengthComputable && o.progress && o.progress(e2);
      }, i.onerror = (e2) => {
        o.fail(e2);
      }, i.send(d), i;
    };
    return { requestNormal: n, uploadFile: n };
  }
  function WebEncoder() {
    let e = (e2) => new TextEncoder().encode(e2), t = (e2) => new TextDecoder().decode(e2);
    return { encoder: e, decoder: t };
  }
  function UniEncoder() {
    var e = String.fromCharCode;
    let t = (e2) => {
      var t2 = unescape(encodeURIComponent(e2)), n2 = new Uint8Array(t2.length);
      return t2.split("").forEach(function(e3, t3) {
        n2[t3] = e3.charCodeAt(0);
      }), n2;
    }, n = (t2) => {
      var n2 = new Uint8Array(t2.buffer, t2.byteOffset, t2.byteLength), s = Array(n2.length);
      return n2.forEach(function(t3, n3) {
        s[n3] = e(t3);
      }), decodeURIComponent(escape(s.join("")));
    };
    return { encoder: t, decoder: n };
  }
  var JTextEncoder = {};
  JTextEncoder = "undefined" == typeof uni ? WebEncoder() : UniEncoder();
  var JTextEncoder$1 = JTextEncoder;
  function UniRequest() {
    function e(e2) {
      const t2 = e2.indexOf("://");
      if (-1 === t2) return null;
      const n2 = e2.slice(0, t2 + 3), s2 = e2.slice(t2 + 3), o = s2.indexOf("/"), i = -1 === o ? s2 : s2.slice(0, o);
      return n2 + i;
    }
    let t = () => {
    }, n = (e2, n2, s2) => {
      n2 = n2 || {}, s2 = s2 || { success: t, fail: t, progress: t };
      let o = n2.headers || {}, i = n2.body || {}, r = uni.request({ url: e2, data: i, header: o, method: n2.method || "GET", success: (t2) => {
        let { data: n3 } = t2;
        s2.success(n3, { responseURL: e2 });
      }, fail: (e3) => {
        s2.fail(e3);
      } });
      return r;
    }, s = (t2, n2, s2) => {
      let { tempPath: o, header: i, method: r, isUniWebThumbnail: a } = n2;
      if (a) {
        let e2 = WebRequest();
        return e2.uploadFile(t2, n2, s2);
      }
      let { objKey: d, policy: c, signVersion: m, signature: p, date: l, credential: E } = n2, u = { key: d, policy: c, "x-oss-signature-version": m, "x-oss-credential": E, "x-oss-date": l, "x-oss-signature": p }, g = e(t2), T = uni.uploadFile({ url: g, filePath: o, header: i, name: "file", formData: u, success: () => {
        let e2 = `${g}/${d}`;
        s2.success({ url: e2 });
      }, fail: (e2) => {
        s2.fail(e2);
      } });
      T.onProgressUpdate((e2) => {
        let { totalBytesSent: t3, totalBytesExpectedToSend: n3 } = e2;
        s2.progress({ loaded: t3, total: n3 });
      });
    };
    return { requestNormal: n, uploadFile: s };
  }
  var JRequest = {};
  JRequest = "undefined" == typeof uni ? WebRequest() : UniRequest();
  var jrequest = JRequest;
  function Uploder(e, { type: t }) {
    let n = (t2, n2, s2) => {
      function o2(e2) {
        let t3 = e2.split(".");
        return t3[t3.length - 1];
      }
      let { token: i2, domain: r2, downloadUrl: a2 } = n2, { file: d, name: c } = t2, m = `${utils.getUUID()}.${o2(d.name)}`;
      c = c || m;
      let p = { fname: c }, l = e.upload(d, m, i2, p);
      l.subscribe({ next: (e2) => {
        let { total: { percent: t3 } } = e2;
        s2.onprogress({ percent: t3 });
      }, error: (e2) => {
        s2.onerror(e2);
      }, complete: (e2) => {
        let { key: t3 } = e2, n3 = `${r2}/${t3}?attname=${c}`;
        n3 = a2 || n3, s2.oncompleted({ url: n3 });
      } });
    }, s = (e2, t2, n2) => {
      let { url: s2, downloadUrl: o2 } = t2, { file: i2, name: r2, tempPath: a2 } = e2;
      jrequest.uploadFile(s2, { ...t2, method: "PUT", headers: { "Content-Type": "" }, tempPath: a2, body: i2 }, { success: (e3) => {
        s2 = e3.url || s2.split("?")[0], s2 = o2 || s2, n2.oncompleted({ url: s2 });
      }, progress: (e3) => {
        let t3 = 100 * (e3.loaded / e3.total);
        n2.onprogress({ percent: t3 });
      }, fail: (e3) => {
        n2.onerror(e3);
      } });
    }, o = (e2, t2, n2) => {
      let { url: s2, downloadUrl: o2 } = t2, { file: i2, name: r2, tempPath: a2 } = e2;
      jrequest.uploadFile(s2, { ...t2, method: "PUT", headers: { "Content-Type": "", "x-amz-acl": "public-read" }, tempPath: a2, body: i2 }, { success: () => {
        s2 = s2.split("?")[0], s2 = o2 || s2, n2.oncompleted({ url: s2 });
      }, progress: (e3) => {
        let t3 = 100 * (e3.loaded / e3.total);
        n2.onprogress({ percent: t3 });
      }, fail: (e3) => {
        n2.onerror(e3);
      } });
    }, i = (e2, i2, r2) => utils.isEqual(t, UPLOAD_TYPE.QINIU) ? n(e2, i2, r2) : utils.isEqual(t, UPLOAD_TYPE.ALI) ? s(e2, i2, r2) : utils.isEqual(t, UPLOAD_TYPE.S3) ? o(e2, i2, r2) : utils.isEqual(t, UPLOAD_TYPE.MINIO) ? o(e2, i2, r2) : void 0, r = (e2, t2, n2 = {}) => {
      let { scale: s2 = 0.4 } = n2, o2 = document.createElement("video");
      o2.src = URL.createObjectURL(e2), o2.preload = "auto", o2.onloadeddata = function() {
        i2();
      };
      var i2 = function() {
        var e3 = document.createElement("canvas");
        let n3 = o2.videoHeight, i3 = o2.videoWidth, r2 = o2.duration;
        e3.width = i3 * s2, e3.height = n3 * s2, e3.getContext("2d").drawImage(o2, 0, 0, e3.width, e3.height), e3.toBlob((e4) => {
          var s3 = new File([e4], "frame.png", { type: "image/png" });
          let o3 = { height: n3, width: i3, duration: r2 };
          t2(s3, o3);
        });
      };
    }, a = (e2, t2, n2 = {}) => {
      let { scale: s2 = 0.4, fileCompressLimit: o2 = 500 } = n2, i2 = e2.size / 1e3, r2 = new Image();
      r2.src = URL.createObjectURL(e2), r2.onload = function() {
        a2();
      };
      var a2 = function() {
        var e3 = document.createElement("canvas");
        let n3 = r2.height, a3 = r2.width;
        i2 <= o2 && (s2 = 1), e3.width = a3 * s2, e3.height = n3 * s2, e3.getContext("2d").drawImage(r2, 0, 0, e3.width, e3.height), e3.toBlob((e4) => {
          var s3 = new File([e4], "tb.png", { type: "image/png" });
          t2(s3, { height: n3, width: a3, type: "image/png" });
        });
      };
    };
    return { exec: i, capture: r, compress: a };
  }
  function WebSession() {
    return sessionStorage;
  }
  function UniSession() {
    let e = {}, t = (t2) => {
      delete e[t2];
    }, n = (t2) => e[t2], s = (t2, n2) => {
      e[t2] = n2;
    };
    return { removeItem: t, getItem: n, setItem: s };
  }
  var JSession = {};
  JSession = "undefined" == typeof uni ? WebSession() : UniSession();
  var JSessionStorage = JSession;
  var check = (e, t, n, s, o = {}) => {
    if (!s && !e.isConnected()) return ErrorType.CONNECTION_NOT_READY;
    let { isChild: i, isArray: r } = o;
    t = t || {};
    let a = (e2, t2, n2) => {
      let s2 = null, { msg: o2, code: i2 } = ErrorType.ILLEGAL_TYPE_PARAMS, r2 = Object.prototype.toString.call(e2);
      return r2 = r2.slice(8, r2.length - 1), utils.isEqual(r2, t2) || (o2 = `${n2} ${o2}, \u4F20\u5165 ${r2}, \u5E94\u4F20: ${t2}`, s2 = { msg: o2, code: i2 }), s2;
    }, d = (e2, t2, n2) => {
      let s2 = null, { msg: o2, code: i2 } = ErrorType.ILLEGAL_PARAMS_EMPTY;
      return utils.isEmpty(e2) && (o2 = `${n2} ${o2}`, s2 = { msg: o2, code: i2 }), s2;
    }, c = (e2, n2, s2) => {
      let a2 = null, { msg: d2, code: c2 } = ErrorType.ILLEGAL_PARAMS;
      return utils.isUndefined(e2) && (d2 = `${n2} ${d2}`, !i && utils.isArray(t) && (d2 = `Array index ${s2} : ${d2}`), i && r && (d2 = `${o.name}[${o.num}].${d2}`), i && !r && (d2 = `${o.name}.${d2}`), a2 = { msg: d2, code: c2 }), a2;
    }, m = (t2, n2, o2) => {
      let { name: i2, type: r2, children: m2 } = t2, p2 = n2[i2], l = null;
      if (l = c(p2, i2, o2), l) return l;
      if (r2 && (l = a(p2, r2, i2), l || (l = d(p2, r2, i2)), !l && !utils.isUndefined(m2))) {
        let t3 = utils.isEqual(r2, "Array");
        l = check(e, p2, m2, s, { num: o2, name: i2, isChild: true, isArray: t3 });
      }
      return l;
    }, p = utils.isArray(t) ? t : [t];
    for (let r2 = 0, i2; r2 < n.length; r2++) {
      i2 = n[r2];
      for (let e2 = 0; e2 < p.length; e2++) {
        let t2 = p[e2], n2 = m(i2, t2, e2);
        if (n2) return n2;
      }
    }
  };
  var getNaviStorageKey = () => `${STORAGE.NAVI}`;
  var orderNum = 0;
  var getNum = () => (orderNum += 1, 65535 < orderNum && (orderNum = 1), orderNum);
  function updateSyncTime(e) {
    let { isSender: t, sentTime: n, io: s } = e, o = STORAGE.SYNC_RECEIVED_MSG_TIME;
    t && (o = STORAGE.SYNC_SENT_MSG_TIME);
    let i = Storage.get(o).time || 0, r = n > i;
    if (r) {
      Storage.set(o, { time: n });
      let e2 = s.getConfig();
      if (e2.isPC) {
        let t2 = {};
        t2[o] = n, e2.$socket.updateSyncTime(t2);
      }
    }
    return r;
  }
  function initSyncTime(e) {
    let { appkey: t, userId: n, times: s } = e;
    Storage.setPrefix(`${t}_${n}`), utils.forEach(s, (e2, t2) => {
      if (utils.isInclude([STORAGE.SYNC_RECEIVED_MSG_TIME, STORAGE.SYNC_SENT_MSG_TIME, STORAGE.SYNC_CONVERSATION_TIME], t2)) {
        let n2 = Storage.get(t2), s2 = n2.time || 0;
        e2 > s2 && Storage.set(t2, { time: e2 });
      }
    });
  }
  function getError(e) {
    let t = ErrorMessages.find((t2) => t2.code == e) || { code: e, msg: "" }, { msg: n } = t;
    return { code: e, msg: n };
  }
  var _MSG_FLAG_NAMES = [{ name: MESSAGE_TYPE.TEXT, isCount: true, isStorage: true }, { name: MESSAGE_TYPE.STREAM_TEXT, isCount: true, isStorage: true }, { name: MESSAGE_TYPE.FILE, isCount: true, isStorage: true }, { name: MESSAGE_TYPE.IMAGE, isCount: true, isStorage: true }, { name: MESSAGE_TYPE.VOICE, isCount: true, isStorage: true }, { name: MESSAGE_TYPE.VIDEO, isCount: true, isStorage: true }, { name: MESSAGE_TYPE.MERGE, isCount: true, isStorage: true, isMerge: true }, { name: MESSAGE_TYPE.RECALL, isCommand: true }, { name: MESSAGE_TYPE.RECALL_INFO, isCommand: true }, { name: MESSAGE_TYPE.READ_MSG, isCommand: true }, { name: MESSAGE_TYPE.READ_GROUP_MSG, isCommand: true }, { name: MESSAGE_TYPE.MODIFY, isCommand: true }, { name: MESSAGE_TYPE.CLEAR_MSG, isCommand: true }, { name: MESSAGE_TYPE.CLEAR_UNREAD, isCommand: true, isCount: false, isStorage: false }];
  var formatter = { toFlag: ({ isCommand: e, isCount: t, isStorage: n, isMerge: s, isMass: o, isStatus: i }) => {
    let r = 0;
    return e && (r |= 1), t && (r |= 2), i && (r |= 4), n && (r |= 8), s && (r |= 32), o && (r |= 128), r;
  }, toMsg: (e) => {
    let t = { 1: { name: "isCommand" }, 2: { name: "isCount" }, 3: { name: "isStatus" }, 4: { name: "isStorage" }, 5: { name: "isUpdated" }, 6: { name: "isMerge" }, 7: { name: "isMute" }, 8: { name: "isMass" }, 11: { name: "isStream" } }, n = {};
    for (let s in t) {
      let o = Math.pow(2, s - 1), i = t[s].name;
      n[i] = 0 !== (e & o);
    }
    return n;
  } };
  var registerMessage = (e) => {
    e = utils.isArray(e) ? e : [e], utils.forEach(e, (e2) => {
      _MSG_FLAG_NAMES.push(e2);
    });
  };
  var getMsgFlag = (e, t = {}) => {
    let n = utils.filter(_MSG_FLAG_NAMES, (t2) => utils.isEqual(t2.name, e))[0] || {}, s = { ...n, ...t }, o = formatter.toFlag(s);
    return o;
  };
  function ConversationUtils() {
    let e = [], t = false, n = (t2) => {
      let n2 = utils.find(e, ({ conversationType: e2, conversationId: n3 }) => utils.isEqual(t2.conversationType, e2) && utils.isEqual(t2.conversationId, n3));
      return -1 < n2;
    }, s = (t2, n2) => {
      n2 = n2 || { isAdd: false }, t2 = utils.isArray(t2) ? t2 : [t2], utils.forEach(t2, (t3) => {
        let s3 = utils.find(e, ({ conversationType: e2, conversationId: n3 }) => utils.isEqual(t3.conversationType, e2) && utils.isEqual(t3.conversationId, n3)), o2 = t3, { latestMessage: i2, updatedTime: r2, conversationExts: a2, mentions: d2, undisturbType: c2 } = t3, m2 = i2.tags, p2 = i2.name, l2 = formatter.toMsg(i2.flags) || {}, E2 = i2.isSender, u = utils.isBoolean(E2) && E2;
        if (!utils.isEqual(s3, -1)) {
          o2 = e.splice(s3, 1)[0];
          let { conversationTitle: n3, conversationPortrait: m3, friendAlias: p3 } = i2;
          n3 = n3 || t3.conversationTitle, m3 = m3 || t3.conversationPortrait;
          let l3 = o2.conversationAlias;
          utils.isEqual(CONVERATION_TYPE.PRIVATE, o2.conversationType) && (l3 = p3), utils.isEmpty(n3) && (n3 = o2.conversationTitle), utils.isEmpty(m3) && (m3 = o2.conversationPortrait), utils.isEmpty(a2) && (a2 = o2.conversationExts), utils.isEqual(i2.name, MESSAGE_TYPE.CLEAR_MSG) && i2.isSender && (i2 = {}), o2 = utils.extend(o2, { latestMessage: i2, conversationTitle: n3, conversationPortrait: m3, conversationExts: a2, conversationAlias: l3, mentions: d2, updatedTime: r2, undisturbType: c2 });
        } else if (!n2.isAdd) {
          var g = i2.unreadIndex || o2.latestUnreadIndex;
          o2.latestUnreadIndex = g, o2.latestReadIndex = g - 1;
        }
        let { unreadCount: T = 0, latestReadIndex: y = 0, latestUnreadIndex: _ = 0 } = o2;
        utils.isEqual(p2, MESSAGE_TYPE.CLEAR_UNREAD) && i2.isSender && (T = 0, i2 = o2.latestMessage), !u && l2.isCount && (_ = i2.unreadIndex || _, T = _ - y), (0 > T || utils.isNull(T)) && (T = 0);
        let C = getDraftKey(o2), S = Storage.get(C);
        S = utils.isEmpty(S) ? "" : S, utils.extend(o2, { draft: S }), utils.isEmpty(m2) || utils.extend(o2, { tags: m2 });
        let O = i2.sentTime || o2.sortTime;
        i2.isMass && u && (O = o2.sortTime), o2 = utils.extend(o2, { sortTime: O, unreadCount: T, latestUnreadIndex: _, latestReadIndex: y }), e.push(o2);
      }), e = utils.quickSort(e, (e2, t3) => e2.sortTime > t3.sortTime);
      let s2 = 1e3;
      e.length > 1e3 && (e.length = 1e3);
    }, o = () => {
      t = true;
    }, i = (e2) => {
      s(e2, { isAdd: true });
    }, r = (t2) => {
      let n2 = t2, s2 = utils.find(e, ({ conversationType: e2, conversationId: n3, latestMessage: s3 = {} }) => {
        let o2 = true;
        return 0 < t2.time && (o2 = t2.time >= s3.sentTime), o2 && utils.isEqual(t2.conversationType, e2) && utils.isEqual(t2.conversationId, n3);
      });
      if (!utils.isEqual(s2, -1)) {
        let t3 = e.splice(s2, 1);
        n2 = t3[0];
      }
      return n2;
    }, a = () => {
      t = false, e.length = 0;
    }, d = (t2) => {
      let n2 = utils.find(e, ({ conversationType: e2, conversationId: n3 }) => utils.isEqual(t2.conversationType, e2) && utils.isEqual(t2.conversationId, n3));
      return utils.isEqual(n2, -1) || utils.extend(e[n2], t2), e[n2] || {};
    }, c = (e2, t2 = {}) => {
      let n2 = [];
      return e2 = utils.isArray(e2) ? e2 : [e2], utils.forEach(e2, (e3) => {
        let s2 = p(e3);
        if (!utils.isEmpty(s2)) {
          utils.extend(s2, t2), utils.isEmpty(t2) && utils.extend(s2, e3);
          let o2 = d(s2);
          n2.push(o2);
        } else n2.push(e3);
      }), n2;
    }, m = () => e, p = (t2) => {
      let n2 = utils.find(e, ({ conversationType: e2, conversationId: n3 }) => utils.isEqual(t2.conversationType, e2) && utils.isEqual(t2.conversationId, n3));
      return e[n2] || {};
    }, l = () => t, E = (t2, n2) => {
      t2 = utils.isArray(t2) ? t2 : [t2];
      let s2 = [];
      return utils.forEach(t2, (t3) => {
        let o2 = utils.find(e, ({ conversationType: e2, conversationId: n3 }) => utils.isEqual(t3.conversationType, e2) && utils.isEqual(t3.conversationId, n3));
        -1 < o2 && (e[o2].latestReadIndex = t3.unreadIndex, e[o2].unreadCount = 0, 0 == n2 && (e[o2].mentions = {}), e[o2].unreadTag = UNREAD_TAG.READ, s2.push(e[o2]));
      }), s2;
    };
    return { remove: r, update: s, clear: a, get: m, isSync: l, add: i, relpace: d, setSynced: o, modify: c, getPer: p, read: E, isExisted: n };
  }
  function checkUploadType(e) {
    e = e || {};
    let t = UPLOAD_TYPE.NONE;
    return e.QiniuError && (t = UPLOAD_TYPE.QINIU), e.urllib && (t = UPLOAD_TYPE.ALI), e && "S3Client" == e.name && (t = UPLOAD_TYPE.S3), e && "minio" == e.name && (t = UPLOAD_TYPE.MINIO), t;
  }
  function formatMediaMessage(e, t) {
    let { name: n, content: s } = e;
    if (utils.isEqual(n, MESSAGE_TYPE.FILE)) {
      let { file: n2 } = s, o = n2.size / 1e3;
      utils.extend(e.content, { size: o, url: t });
    }
    if (utils.isEqual(n, MESSAGE_TYPE.IMAGE)) {
      let { height: n2, width: o } = s, i = "h";
      o > n2 && (i = "w");
      let r = `${t}&imageView2/2/${i}/100`;
      utils.extend(e.content, { url: t, thumbnail: r });
    }
    return utils.isInclude([MESSAGE_TYPE.VIDEO, MESSAGE_TYPE.VOICE], n) && utils.extend(e.content, { url: t }), e;
  }
  function uploadThumbnail(e, t, n) {
    return "undefined" != typeof uni && uni.compressImage ? uploadUniThumbnail(e, t, n) : void uploadWebThumbnail(e, t, n);
  }
  function uploadUniThumbnail(e, t, n) {
    let { type: s, content: o } = t, i = Uploder(e, { type: s }), { tempPath: r } = o;
    uni.compressImage({ src: r, quality: 25, success: (e2) => {
      let s2 = { onprogress: utils.noop, oncompleted: ({ url: e3 }) => {
        let t2 = null;
        uni.getImageInfo({ src: r, success: function(s3) {
          n(t2, e3, s3);
        } });
      }, onerror: (e3) => {
        n(e3);
      } };
      i.exec({ tempPath: e2.tempFilePath }, t, s2);
    } });
  }
  function uploadWebThumbnail(e, t, n) {
    let { type: s, token: o, domain: i, file: r, url: a } = t, d = Uploder(e, { type: s });
    d.compress(r, (e2, s2) => {
      let r2 = { file: e2 }, c = { token: o, domain: i, url: a, ...t, isUniWebThumbnail: true }, m = { onprogress: utils.noop, oncompleted: ({ url: e3 }) => {
        let t2 = null;
        n(t2, e3, { ...s2, isUniWebThumbnail: true });
      }, onerror: (e3) => {
        n(e3);
      } };
      d.exec(r2, c, m);
    }, t);
  }
  function uploadFrame(e, t, n) {
    return isUni() ? uploadUniFrame(e, t, n) : void uploadWebFrame(e, t, n);
  }
  function uploadUniFrame(e, t, n) {
    let s = null, o = "";
    n(s, o, t.content);
  }
  function uploadWebFrame(e, t, n) {
    let { type: s, token: o, domain: i, file: r, url: a } = t, d = Uploder(e, { type: s });
    d.capture(r, (e2, s2) => {
      let r2 = { file: e2 }, c = { token: o, domain: i, url: a, ...t }, m = { onprogress: utils.noop, oncompleted: ({ url: e3 }) => {
        let t2 = null;
        n(t2, e3, s2);
      }, onerror: (e3) => {
        n(e3);
      } };
      d.exec(r2, c, m);
    }, t);
  }
  function getDraftKey(e) {
    return `draft_${e.conversationType}_${e.conversationId}`;
  }
  function formatUser(e) {
    let t = utils.toObject(e.extFields);
    return { id: e.userId, name: e.nickname || "", portrait: e.userPortrait || "", updatedTime: e.updatedTime || 0, exts: t || {}, type: e.userType || 0 };
  }
  function formatGroupMember(e) {
    e || (e = { extFields: [] });
    let t = utils.toObject(e.extFields);
    return { name: e.grpDisplayName || "", updatedTime: e.updatedTime || 0, exts: t || {} };
  }
  function toKVs(e) {
    let t = [];
    return utils.forEach(e, (e2, n) => {
      t.push({ key: n, value: e2 });
    }), t;
  }
  function formatProvider(e, t) {
    let n = {};
    return utils.forEach(e, (e2) => {
      n[e2] = function() {
        let n2 = [];
        for (let e3 = 0; e3 < arguments.length; e3++) {
          let t2 = arguments[e3], s2 = {};
          s2 = utils.isArray(t2) ? t2 : clone(t2), n2.push(s2);
        }
        let s = t[e2];
        return s ? s(...n2) : Promise.reject(ErrorType.SDK_FUNC_NOT_DEFINED);
      };
    }), n;
  }
  function clone(e) {
    let t = (e2) => {
      let n2 = e2;
      return utils.forEach(e2, (e3, s) => {
        n2[s] = utils.isObject(e3) ? t(e3) : utils.isArray(e3) ? utils.clone(e3) : e3;
      }), n2;
    }, n = t(e);
    return n;
  }
  function isDesktop() {
    return "undefined" != typeof JGChatPCClient;
  }
  function getSessionId() {
    return "s-xxxxxxxxxx".replace(/[xy]/g, function(e) {
      let t = 0 | 16 * Math.random(), n = "x" == e ? t : 8 | 3 & t;
      return n.toString(16);
    });
  }
  function getTokenKey(e, t) {
    return `${e}_${t}`;
  }
  function genUId() {
    return "xxxxxxxxxxxx".replace(/[xy]/g, function(e) {
      let t = 0 | 16 * Math.random(), n = "x" == e ? t : 8 | 3 & t;
      return n.toString(16);
    });
  }
  function getClientSession() {
    let e = JSessionStorage.getItem(STORAGE.CLIENT_SESSION);
    return e || (e = genUId(), JSessionStorage.setItem(STORAGE.CLIENT_SESSION, e)), e;
  }
  function encrypto(e, t) {
    let n = [];
    return e.forEach((e2, s) => {
      let o = s % 8, i = e2 ^ t[o];
      n.push(i);
    }), new Uint8Array(n);
  }
  function decrypto(e, t) {
    let n = [];
    return e.forEach((e2, s) => {
      let o = s % 8, i = e2 ^ t[o];
      n.push(i);
    }), new Uint8Array(n);
  }
  function reportLogs({ logger: e, params: t }) {
    return e.report({ ...t });
  }
  function isUni() {
    return "undefined" != typeof uni;
  }
  async function signatureWithNonce(e, t, n) {
    e = e || "", t = t || "", n = n || "";
    let s = `${e}${t}${n}`, o = new TextEncoder().encode(s), i = new TextEncoder().encode(n), r = await crypto.subtle.importKey("raw", i, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), a = await crypto.subtle.sign("HMAC", r, o), d = Array.from(new Uint8Array(a)), c = d.map((e2) => e2.toString(16).padStart(2, "0")).join("");
    return c;
  }
  var common = { check, getNum, getTokenKey, getNaviStorageKey, initSyncTime, updateSyncTime, getError, ConversationUtils, checkUploadType, formatMediaMessage, uploadThumbnail, uploadFrame, getDraftKey, formatUser, toKVs, registerMessage, getMsgFlag, formatter, formatProvider, isDesktop, getSessionId, getClientSession, encrypto, decrypto, reportLogs, isUni, formatGroupMember, signatureWithNonce };
  function getConnectBody({ data: e }) {
    let { appkey: t, token: n, deviceId: s, platform: o, clientSession: i, sdkVersion: r } = e, a = "jug9le1m", d = $root.lookup("codec.ConnectMsgBody"), c = d.create({ appkey: t, token: n, platform: o, deviceId: s, clientSession: i, protoId: a, sdkVersion: r }), m = d.encode(c).finish();
    return { buffer: m };
  }
  async function getPublishBody({ data: e, callback: t, index: n }, s) {
    let { conversationId: o, conversationType: i, topic: r } = e, a = [], { msgEncryptHook: d } = s.getConfig();
    if (d = d || {}, utils.isAsyncFunction(d.onEncrypt) || utils.isFunction(d.onEncrypt) || (d = { onEncrypt: async (e2) => e2.buffer }), utils.isInclude([COMMAND_TOPICS.SEND_GROUP, COMMAND_TOPICS.SEND_PRIVATE, COMMAND_TOPICS.SEND_CHATROOM], r)) {
      let { name: t2, content: n2, mentionInfo: s2, flag: r2, mergeMsg: l2, referMsg: E2, push: u2, clientMsgId: g, lifeTime: T, lifeTimeAfterRead: y } = e;
      n2 = utils.toJSON(n2);
      let _ = $root.lookup("codec.UpMsg"), C = {};
      if (s2) {
        let { members: t3 = [], mentionType: e2 } = s2;
        t3 = utils.map(t3, (e3) => ({ userId: e3.id })), utils.extend(C, { mentionType: e2, targetUsers: t3 });
      }
      if (!utils.isEmpty(E2)) {
        let { messageIndex: e2, sentTime: t3, messageId: n3, sender: s3 = { exts: {} } } = E2, o2 = utils.toJSON(E2.content);
        var c = JTextEncoder$1.encoder(o2), m = await d.onEncrypt({ buffer: c, name: E2.name, conversationType: E2.conversationType, conversationId: E2.conversationId });
        E2 = {
          msgIndex: e2,
          msgTime: t3,
          msgId: n3,
          msgContent: m,
          msgType: E2.name,
          type: E2.conversationType,
          senderId: s3.id
          // targetUserInfo: referTarget
        };
      }
      var p = JTextEncoder$1.encoder(n2);
      p = await d.onEncrypt({ buffer: p, name: t2, conversationType: i, conversationId: o });
      let S = { msgType: t2, mentionInfo: C, flags: r2, referMsg: E2, mergedMsgs: l2, clientUid: g, msgContent: p };
      if (u2) {
        let { text: e2, title: t3, jPushOptions: n3 } = u2, s3 = { title: t3, pushText: e2, jPushOptions: n3 };
        s3 = utils.clone(s3), utils.isEmpty(s3) || (S = utils.extend(S, { pushData: s3 }));
      }
      utils.isNumber(T) && (S.lifeTime = T), utils.isNumber(y) && (S.lifeTimeAfterRead = y);
      let O = _.create(S);
      a = _.encode(O).finish();
    }
    let l = $root.lookup("codec.PublishMsgBody"), E = l.create({ index: n, targetId: o, topic: r, data: a }), u = l.encode(E).finish();
    return { buffer: u };
  }
  function getPublishAckBody({ data: e }) {
    let { msgIndex: t, ackIndex: n } = e, s = $root.lookup("codec.PublishAckMsgBody"), o = s.create({ index: n, msgIndex: t, code: 0 }), i = s.encode(o).finish();
    return { buffer: i };
  }
  async function getQueryBody({ data: e, callback: t, index: n }, s) {
    let { targetId: o, userId: i, topic: r } = e, a = [], { msgEncryptHook: d } = s.getConfig();
    if (d = d || {}, utils.isAsyncFunction(d.onEncrypt) || utils.isFunction(d.onEncrypt) || (d = { onEncrypt: async (e2) => e2.buffer }), utils.isEqual(r, COMMAND_TOPICS.HISTORY_MESSAGES)) {
      let { conversationType: t2, time: n2, count: s2, order: i2, names: r2 } = e, d2 = $root.lookup("codec.QryHisMsgsReq"), c2 = d2.create({ converId: o, type: t2, startTime: n2, count: s2, order: i2, msgTypes: r2 });
      a = d2.encode(c2).finish();
    }
    if (utils.isInclude([COMMAND_TOPICS.PUBLIC_CONVERSATIONS, COMMAND_TOPICS.CONVERSATIONS], r)) {
      let { count: t2, time: n2, order: s2, conversationType: r2, tag: d2, exceptTag: c2 } = e;
      o = i;
      let m2 = $root.lookup("codec.QryConversationsReq"), p2 = { startTime: n2, count: t2, order: s2 };
      utils.isUndefined(r2) || utils.extend(p2, { channelType: r2 }), d2 && utils.extend(p2, { tag: d2 }), c2 && utils.extend(p2, { exceptTag: c2 });
      let l = m2.create(p2);
      a = m2.encode(l).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.GET_CONVERSATION, r)) {
      let { conversation: t2, userId: n2 } = e, { conversationId: s2, conversationType: i2 } = t2, r2 = $root.lookup("codec.QryConverReq"), d2 = r2.create({ channelType: i2, targetId: s2 });
      o = n2, a = r2.encode(d2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.SYNC_CONVERSATIONS, r)) {
      let { count: t2, syncTime: n2 } = e;
      o = i;
      let s2 = $root.lookup("codec.SyncConversationsReq"), r2 = s2.create({ startTime: n2, count: t2 });
      a = s2.encode(r2).finish();
    }
    if (utils.isEqual(r, COMMAND_TOPICS.SYNC_MESSAGES)) {
      let { syncTime: t2, containsSendBox: n2, sendBoxSyncTime: s2 } = e;
      o = i;
      let r2 = $root.lookup("codec.SyncMsgReq"), d2 = r2.create({ syncTime: t2, containsSendBox: n2, sendBoxSyncTime: s2 });
      a = r2.encode(d2).finish();
    }
    if (utils.isEqual(r, COMMAND_TOPICS.SYNC_CHATROOM_MESSAGES)) {
      let { syncTime: t2, chatroomId: n2, count: s2 } = e, i2 = $root.lookup("codec.SyncChatroomReq"), r2 = i2.create({ syncTime: t2, chatroomId: n2, count: s2 });
      o = n2, a = i2.encode(r2).finish();
    }
    if (utils.isEqual(r, COMMAND_TOPICS.SYNC_CHATROOM_ATTRS)) {
      let { syncTime: t2, chatroomId: n2 } = e, s2 = $root.lookup("codec.SyncChatroomReq"), i2 = s2.create({ syncTime: t2, chatroomId: n2 });
      o = n2, a = s2.encode(i2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.GET_MSG_BY_IDS, r)) {
      let { conversationId: t2, conversationType: n2, messageIds: s2, userId: i2 } = e, r2 = $root.lookup("codec.QryHisMsgByIdsReq"), d2 = r2.create({ channelType: n2, targetId: t2, msgIds: s2 });
      o = i2, a = r2.encode(d2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.GET_UNREAD_TOTLAL_CONVERSATION, r)) {
      o = i;
      let t2 = $root.lookup("codec.QryTotalUnreadCountReq"), { conversationTypes: s2 = [], ignoreConversations: r2 = [], tag: n2 } = e, d2 = [];
      utils.forEach(r2, ({ conversationId: e2, conversationType: t3 }) => {
        d2.push({ targetId: e2, channelType: t3 });
      });
      let c2 = { channelTypes: s2, ignoreConvers: d2 };
      n2 && utils.extend(c2, { tag: n2 });
      let m2 = t2.create({ filter: c2 });
      a = t2.encode(m2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.CLEAR_UNREAD_TOTLAL_CONVERSATION, r)) {
      o = i;
      let e2 = $root.lookup("codec.QryTotalUnreadCountReq"), t2 = e2.create({});
      a = e2.encode(t2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.READ_MESSAGE, r)) {
      let { messages: t2 } = e;
      t2 = utils.isArray(t2) ? t2 : [t2];
      let n2 = CONVERATION_TYPE.PRIVATE, s2 = "", i2 = utils.map(t2, (e2) => {
        let { conversationType: t3, conversationId: i3, sentTime: r3, messageId: a2, unreadIndex: d3 } = e2;
        return n2 = t3, s2 = i3, o = i3, { msgId: a2, msgTime: r3, msgIndex: d3 };
      }), r2 = $root.lookup("codec.MarkReadReq"), d2 = r2.create({ channelType: n2, targetId: s2, msgs: i2 });
      a = r2.encode(d2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.GET_READ_MESSAGE_DETAIL, r)) {
      let { message: t2 } = e, { conversationType: n2, conversationId: s2, messageId: i2 } = t2, r2 = $root.lookup("codec.QryReadDetailReq"), d2 = r2.create({ channelType: n2, targetId: s2, msgId: i2 });
      o = i2, a = r2.encode(d2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.GET_MENTION_MSGS, r)) {
      let { conversationId: t2, conversationType: n2, count: s2, order: i2, messageIndex: r2, userId: d2, onlyUnread: c2 } = e, m2 = $root.lookup("codec.QryMentionMsgsReq"), p2 = m2.create({ targetId: t2, channelType: n2, count: s2, order: i2, startIndex: r2, onlyUnread: c2 });
      o = d2, a = m2.encode(p2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.GET_FILE_TOKEN, r)) {
      o = i;
      let { type: t2, ext: n2 } = e, s2 = $root.lookup("codec.QryUploadTokenReq"), r2 = s2.create({ fileType: t2, ext: n2 });
      a = s2.encode(r2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.GET_USER_INFO, r)) {
      o = i;
      let e2 = $root.lookup("codec.UserIdReq"), t2 = e2.create({ userId: i });
      a = e2.encode(t2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.GET_MERGE_MSGS, r)) {
      let { messageId: t2, time: n2, count: s2, order: i2 } = e;
      o = t2;
      let r2 = $root.lookup("codec.QryMergedMsgsReq"), d2 = r2.create({ startTime: n2, count: s2, order: i2 });
      a = r2.encode(d2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.GET_FIRST_UNREAD_MSG, r)) {
      let { conversationType: t2, conversationId: n2 } = e;
      o = n2;
      let s2 = $root.lookup("codec.QryFirstUnreadMsgReq"), i2 = s2.create({ channelType: t2, targetId: n2 });
      a = s2.encode(i2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.QUERY_TOP_CONVERSATIONS, r)) {
      let { time: t2, userId: n2, sortType: s2 } = e, i2 = $root.lookup("codec.QryTopConversReq"), r2 = i2.create({ startTime: t2, sortType: s2 });
      o = n2, a = i2.encode(r2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.RECALL, r)) {
      let { messageId: t2, sentTime: n2, exts: s2, conversationType: i2, conversationId: r2 } = e, d2 = [];
      utils.forEach(s2, (e2, t3) => {
        d2.push({ key: t3, value: e2 });
      });
      let c2 = $root.lookup("codec.RecallMsgReq"), m2 = c2.create({ targetId: r2, channelType: i2, msgId: t2, msgTime: n2, exts: d2 });
      o = r2, a = c2.encode(m2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.CLEAR_UNREAD, r)) {
      let { conversations: t2, userId: n2 } = e;
      t2 = utils.isArray(t2) ? t2 : [t2];
      let i2 = $root.lookup("codec.ClearUnreadReq"), r2 = s.getCurrentUser(), d2 = utils.map(t2, ({ conversationType: e2, conversationId: t3, unreadIndex: n3 }) => ({ channelType: e2, targetId: t3, latestReadIndex: 0 == r2.mentionClearType ? n3 : 0 })), c2 = i2.create({ conversations: d2 });
      o = n2, a = i2.encode(c2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.SET_ALL_DISTURB, r)) {
      let { userId: t2, times: n2, timezone: s2, type: i2 } = e, r2 = $root.lookup("codec.UserUndisturb"), d2 = utils.isEqual(UNDISTURB_TYPE.DISTURB, i2), c2 = r2.create({ switch: d2, timezone: s2, rules: n2 });
      o = t2, a = r2.encode(c2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.GET_ALL_DISTURB, r)) {
      let { userId: t2 } = e, n2 = $root.lookup("codec.Nil"), s2 = n2.create({});
      o = t2, a = n2.encode(s2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.MARK_CONVERSATION_UNREAD, r)) {
      let { userId: t2, conversations: n2 } = e;
      n2 = utils.map(n2, (e2) => {
        let { conversationId: t3, conversationType: n3, unreadTag: s3 } = e2;
        return { channelType: n3, targetId: t3, unreadTag: s3 };
      });
      let s2 = $root.lookup("codec.ConversationsReq"), i2 = s2.create({ conversations: n2 });
      o = t2, a = s2.encode(i2).finish();
    }
    if (utils.isInclude([COMMAND_TOPICS.SET_CHATROOM_ATTRIBUTES, COMMAND_TOPICS.REMOVE_CHATROOM_ATTRIBUTES], r)) {
      let { chatroom: { id: t2, attributes: n2, options: s2 } } = e, { notify: i2 } = s2, r2 = $root.lookup("codec.ChatAttBatchReq"), d2 = { atts: n2 };
      utils.isUndefined(i2) || utils.extend(d2, { msg: JTextEncoder$1.encoder(i2) });
      let c2 = r2.create(d2);
      o = t2, a = r2.encode(c2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.REMOVE_CONVERSATION, r)) {
      let { conversations: t2, userId: n2 } = e;
      t2 = utils.isArray(t2) ? t2 : [t2];
      let s2 = utils.map(t2, ({ conversationType: e2, conversationId: t3 }) => ({ channelType: e2, targetId: t3 })), i2 = $root.lookup("codec.DelConversationReq"), r2 = i2.create({ conversations: s2 });
      o = n2, a = i2.encode(r2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.UPDATE_MESSAGE, r)) {
      let { conversationId: t2, conversationType: n2, messageId: s2, content: i2, sentTime: r2, msgName: c2 } = e, m2 = $root.lookup("codec.ModifyMsgReq");
      i2 = utils.toJSON(i2);
      let p2 = JTextEncoder$1.encoder(i2);
      p2 = await d.onEncrypt({ buffer: p2, name: c2, conversationType: n2, conversationId: t2 });
      let l = m2.create({ channelType: n2, targetId: t2, msgId: s2, msgTime: r2, msgType: c2, msgContent: p2 });
      o = t2, a = m2.encode(l).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.CLEAR_MESSAGE, r)) {
      let { conversationId: t2, conversationType: n2, time: s2 } = e, i2 = $root.lookup("codec.CleanHisMsgReq"), r2 = i2.create({ channelType: n2, targetId: t2, cleanMsgTime: s2 });
      o = t2, a = i2.encode(r2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.JOIN_CHATROOM, r)) {
      let { chatroom: { id: t2, isAutoCreate: n2 } } = e, s2 = $root.lookup("codec.ChatRoomReq"), i2 = s2.create({ chatId: t2, isAutoCreate: n2 });
      o = t2, a = s2.encode(i2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.QUIT_CHATROOM, r)) {
      let { chatroom: { id: t2 } } = e, n2 = $root.lookup("codec.ChatRoomReq"), s2 = n2.create({ chatId: t2 });
      o = t2, a = n2.encode(s2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.INSERT_CONVERSATION, r)) {
      let { conversation: t2, userId: n2 } = e, { conversationId: s2, conversationType: i2 } = t2, r2 = $root.lookup("codec.Conversation"), d2 = r2.create({ channelType: i2, targetId: s2 });
      o = n2, a = r2.encode(d2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.MUTE_CONVERSATION, r)) {
      let { userId: t2, conversations: n2 } = e, s2 = utils.isArray(n2) ? n2 : [n2];
      s2 = utils.map(s2, (e2) => {
        let { conversationType: t3, conversationId: n3, undisturbType: s3 } = e2;
        return { targetId: n3, channelType: t3, undisturbType: s3 };
      });
      let i2 = $root.lookup("codec.UndisturbConversReq"), r2 = i2.create({ userId: t2, items: s2 });
      o = t2, a = i2.encode(r2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.TOP_CONVERSATION, r)) {
      let { userId: t2, conversations: n2 } = e, s2 = utils.isArray(n2) ? n2 : [n2];
      s2 = utils.map(s2, (e2) => {
        let { conversationType: t3, conversationId: n3, isTop: s3 } = e2;
        return { targetId: n3, channelType: t3, isTop: s3 };
      });
      let i2 = $root.lookup("codec.ConversationsReq"), r2 = i2.create({ conversations: s2 });
      o = t2, a = i2.encode(r2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.REMOVE_MESSAGE, r)) {
      let { userId: t2, messages: n2 } = e, s2 = [], i2 = "", r2 = CONVERATION_TYPE.PRIVATE;
      utils.forEach(n2, (e2) => {
        let { conversationType: t3, conversationId: n3, messageIndex: o2, sentTime: a2, messageId: d3 } = e2;
        i2 = n3, r2 = t3, s2.push({ msgId: d3, msgIndex: o2, msgTime: a2 });
      });
      let d2 = $root.lookup("codec.DelHisMsgsReq"), c2 = d2.create({ channelType: r2, targetId: i2, msgs: s2 });
      o = i2, a = d2.encode(c2).finish();
    }
    if (utils.isInclude([COMMAND_TOPICS.ADD_MSG_REACTION, COMMAND_TOPICS.REMOVE_MSG_REACTION], r)) {
      let { messageId: t2, reactionId: n2, userId: s2, conversationId: i2, conversationType: r2 } = e, d2 = $root.lookup("codec.MsgExt"), c2 = d2.create({ channelType: r2, targetId: i2, msgId: t2, ext: { key: n2, value: s2 } });
      o = t2, a = d2.encode(c2).finish();
    }
    if (utils.isInclude([COMMAND_TOPICS.CONVERSATION_TAG_ADD, COMMAND_TOPICS.CONVERSATION_TAG_REMOVE], r)) {
      let { userId: t2, tag: n2 } = e, { name: i2 = "", id: s2, conversations: r2 = [] } = n2, d2 = utils.map(r2, ({ conversationId: e2, conversationType: t3 }) => ({ targetId: e2, channelType: t3 })), c2 = $root.lookup("codec.TagConvers"), m2 = c2.create({ tag: s2, tagName: i2, convers: d2 });
      o = t2, a = c2.encode(m2).finish();
    }
    if (utils.isInclude([COMMAND_TOPICS.TAG_CREATE, COMMAND_TOPICS.TAG_REMOVE], r)) {
      let { userId: t2, tag: n2 } = e, s2 = utils.isArray(n2) ? n2 : [n2];
      s2 = utils.map(s2, (e2) => ({ tag: e2.id, tagName: e2.name, tagOrder: e2.order }));
      let i2 = $root.lookup("codec.UserConverTags"), r2 = i2.create({ tags: s2 });
      o = t2, a = i2.encode(r2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.TAG_QUERY, r)) {
      let { userId: t2 } = e, n2 = $root.lookup("codec.Nil"), s2 = n2.create({});
      o = t2, a = n2.encode(s2).finish();
    }
    if (utils.isInclude([COMMAND_TOPICS.RTC_CREATE_ROOM, COMMAND_TOPICS.RTC_JOIN_ROOM], r)) {
      let { room: t2, user: n2 } = e, { id: s2, type: i2, option: d2 = {} } = t2, { cameraEnable: c2 = false, micEnable: m2 = false } = d2, p2 = $root.lookup("codec.RtcRoomReq"), l = p2.create({ roomId: s2, roomType: i2, joinMember: { member: n2, rtcState: RTC_STATE.NONE, cameraEnable: c2, micEnable: m2 } });
      o = n2.id, utils.isEqual(COMMAND_TOPICS.RTC_JOIN_ROOM, r) && (o = t2.id), a = p2.encode(l).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.RTC_QUIT_ROOM, r)) {
      let { room: t2 } = e, n2 = $root.lookup("codec.RtcRoomReq"), s2 = n2.create({ roomId: t2.id, roomType: t2.type });
      o = t2.id, a = n2.encode(s2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.RTC_QRY_ROOM, r)) {
      let { room: t2 } = e, n2 = $root.lookup("codec.Nil"), s2 = n2.create({});
      o = t2.id, a = n2.encode(s2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.RTC_PING, r)) {
      let { room: t2 } = e, n2 = $root.lookup("codec.Nil"), s2 = n2.create({});
      o = t2.id, a = n2.encode(s2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.RTC_INVITE, r)) {
      let { roomId: t2, roomType: n2, memberIds: s2, channel: i2, user: r2, mediaType: d2, ext: c2, attachedConversation: m2 } = e, p2 = $root.lookup("codec.RtcInviteReq"), l = { roomId: t2, roomType: n2, targetIds: s2, rtcChannel: i2, rtcMediaType: d2, ext: c2 || "" };
      if (!utils.isEmpty(m2)) {
        let { conversationType: e2, conversationId: t3, subChannel: n3 } = m2;
        l.attachedConver = { channelType: e2, targetId: t3, subChannel: n3 || "" };
      }
      let E = p2.create(l);
      o = t2, a = p2.encode(E).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.RTC_UPDATE_STATE, r)) {
      let { memberId: t2, state: n2, roomId: s2 } = e, i2 = $root.lookup("codec.RtcMember"), r2 = i2.create({ member: { userId: t2 }, rtcState: n2 });
      o = s2, a = i2.encode(r2).finish();
    }
    if (utils.isInclude([COMMAND_TOPICS.RTC_ACCEPT, COMMAND_TOPICS.RTC_HANGUP], r)) {
      let { roomId: t2, user: n2 } = e, s2 = $root.lookup("codec.Nil"), i2 = s2.create({});
      o = t2, a = s2.encode(i2).finish();
    }
    if (utils.isInclude([COMMAND_TOPICS.SET_TOP_MSG, COMMAND_TOPICS.DEL_TOP_MSG], r)) {
      let { conversationId: t2, conversationType: n2, messageId: s2, isTop: i2, userId: r2 } = e, d2 = $root.lookup("codec.SetTopMsgReq"), c2 = d2.create({ channelType: n2, targetId: t2, msgId: s2 });
      o = r2, a = d2.encode(c2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.GET_TOP_MSG, r)) {
      let { conversationId: t2, conversationType: n2 } = e, s2 = $root.lookup("codec.GetTopMsgReq"), i2 = s2.create({ channelType: n2, targetId: t2 });
      o = t2, a = s2.encode(i2).finish();
    }
    if (utils.isInclude([COMMAND_TOPICS.MSG_ADD_FAVORITE, COMMAND_TOPICS.MSG_REMOVE_FAVORITE], r)) {
      let { messages: t2, userId: n2 } = e, s2 = $root.lookup("codec.FavoriteMsgIds"), i2 = utils.map(t2, (e2) => {
        let { conversationId: t3, conversationType: n3, senderId: s3, messageId: o2 } = e2;
        return { channelType: n3, receiverId: t3, senderId: s3, msgId: o2 };
      }), r2 = s2.create({ items: i2 });
      o = n2, a = s2.encode(r2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.MSG_QRY_FAVORITE, r)) {
      let { limit: t2, offset: n2, userId: s2 } = e, i2 = $root.lookup("codec.QryFavoriteMsgsReq"), r2 = i2.create({ limit: t2, offset: n2 });
      o = s2, a = i2.encode(r2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.UPLOAD_PUSH_TOKEN, r)) {
      let { deviceId: t2, pushToken: n2, platform: s2, packageName: i2, pushChannel: r2, userId: d2 } = e, c2 = $root.lookup("codec.RegPushTokenReq"), m2 = c2.create({ deviceId: t2, pushToken: n2, platform: s2, packageName: i2, pushChannel: r2 });
      o = d2, a = c2.encode(m2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.SWITCH_PUSH, r)) {
      let { isOpen: t2 } = e, n2 = $root.lookup("codec.PushSwitch"), s2 = n2.create({ switch: t2 });
      o = i, a = n2.encode(s2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.BATCH_TRANSLATE, r)) {
      let { userId: t2, content: n2, sourceLang: s2, targetLang: i2 } = e, r2 = $root.lookup("codec.TransReq"), d2 = [];
      utils.forEach(n2, (e2, t3) => {
        d2.push({ key: t3, content: e2 });
      }), s2 = utils.isEqual(s2, "auto") ? "" : s2;
      let c2 = r2.create({ items: d2, sourceLang: s2, targetLang: i2 });
      o = t2, a = r2.encode(c2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.MSG_CONVERSATION_SEARCH, r)) {
      let { conversationId: t2, conversationType: n2, keyword: s2, count: i2 } = e, r2 = $root.lookup("codec.SearchMsgsReq"), d2 = r2.create({ keyword: s2, count: i2, channelType: n2, targetId: t2 });
      o = t2, a = r2.encode(d2).finish();
    }
    if (utils.isEqual(COMMAND_TOPICS.MSG_GLOBAL_SEARCH, r)) {
      let { keyword: t2, count: n2, userId: s2 } = e, i2 = $root.lookup("codec.SearchMsgsReq"), r2 = i2.create({ keyword: t2, count: n2 });
      o = s2, a = i2.encode(r2).finish();
    }
    if (utils.isInclude([COMMAND_TOPICS.GET_USER_STATUS, COMMAND_TOPICS.SUB_USER_STATUS], r)) {
      let { userIds: t2, userId: n2 } = e, s2 = $root.lookup("codec.UserIdsReq"), i2 = s2.create({ userIds: t2 });
      o = n2, a = s2.encode(i2).finish();
    }
    let c = $root.lookup("codec.QueryMsgBody"), m = c.create({ index: n, topic: r, targetId: o, data: a }), p = c.encode(m).finish();
    return { buffer: p };
  }
  function getPingBody() {
    return {};
  }
  function Encoder(e, t) {
    let n = $root.lookup("codec.ImWebsocketMsg"), s = async (s2, o) => {
      let i = {}, r = {}, a = { version: 1, cmd: s2, qos: QOS.YES }, { counter: d, callback: c, index: m } = o;
      switch (s2) {
        case SIGNAL_CMD.CONNECT:
          i = getConnectBody(o), r = { counter: d };
          break;
        case SIGNAL_CMD.PUBLISH:
          i = await getPublishBody(o, t), r = { callback: c, data: o.data, counter: d };
          break;
        case SIGNAL_CMD.PUBLISH_ACK:
          i = getPublishAckBody(o), r = { callback: c, data: o.data, counter: d };
          break;
        case SIGNAL_CMD.QUERY:
          i = await getQueryBody(o, t);
          let { targetId: e2, userId: n2, topic: s3 } = o.data;
          r = { callback: c, index: m, topic: s3, targetId: e2, counter: d };
          break;
        case SIGNAL_CMD.PING:
          i = getPingBody(), r = { counter: d };
      }
      if (e.set(m, r), i.buffer) {
        let t2 = e.get(STORAGE.CRYPTO_RANDOM), n2 = common.encrypto(i.buffer, t2);
        utils.extend(a, { payload: n2 });
      }
      let p = n.create(a), l = n.encode(p).finish();
      return l;
    };
    return { encode: s };
  }
  function InfoCacher() {
    let e = Cache(), t = (t2, n2 = {}) => {
      let s2 = e.get(t2);
      utils.isEmpty(s2) && (s2 = { updatedTime: 0 }), n2.updatedTime > s2.updatedTime && e.set(t2, n2);
    }, n = (t2) => {
      let n2 = e.get(t2) || {};
      return n2;
    }, s = () => {
      e.clear();
    };
    return { set: t, get: n, clear: s };
  }
  var $groupCacher = InfoCacher();
  var GroupCacher = { ...$groupCacher };
  var $userCacher = InfoCacher();
  var UserCacher = { ...$userCacher };
  async function msgFormat(e, { currentUser: t, io: n }) {
    let { msgItems: s, converTags: o, undisturbType: i, msgExtSet: r, senderId: a, unreadIndex: d, memberCount: c, referMsg: m, readCount: p, msgId: l, msgTime: E, msgType: u, msgContent: g, type: T, targetId: y, mentionInfo: _, isSend: C, msgIndex: S, isRead: O, flags: f, targetUserInfo: I, groupInfo: R, grpMemberInfo: A, destroyTime: N, lifeTimeAfterRead: M, readTime: v, friendInfo: h } = e, D = "";
    if (g && 0 < g.length) {
      let { msgEncryptHook: e2 } = n.getConfig();
      e2 = e2 || {}, utils.isAsyncFunction(e2.onDecrypt) || utils.isFunction(e2.onDecrypt) || (e2 = { onDecrypt: async (e3) => e3.buffer });
      var U = [
        MESSAGE_TYPE.RECALL,
        MESSAGE_TYPE.RECALL_INFO,
        MESSAGE_TYPE.READ_MSG,
        MESSAGE_TYPE.READ_GROUP_MSG,
        // MESSAGE_TYPE.MODIFY,
        MESSAGE_TYPE.CLEAR_MSG,
        MESSAGE_TYPE.CLEAR_UNREAD
      ];
      D = utils.isInclude(U, u) ? g : await e2.onDecrypt({ buffer: g, name: u, conversationType: T, conversationId: y }), D = JTextEncoder$1.decoder(D), D = utils.parse(D);
    }
    I = I || { userId: a }, R = R || { groupId: y };
    let b = I.userId, x = R.groupId;
    GroupCacher.set(x, R), UserCacher.set(b, I);
    let G = common.formatUser(I);
    if (utils.isUndefined(G.name)) {
      let e2 = UserCacher.get(b);
      G = utils.isEmpty(e2) ? { id: b } : e2;
    }
    if (utils.isUndefined(R.groupName)) {
      let e2 = GroupCacher.get(x);
      R = utils.isEmpty(e2) ? { id: x } : e2;
    }
    if (_) {
      let { targetUsers: e2, mentionType: t2 } = _, n2 = utils.map(e2, (e3) => (e3 = common.formatUser(e3), e3));
      _ = { mentionType: t2, members: n2 };
    }
    let k = {};
    if (m) {
      let e2 = m.msgContent || "";
      0 != e2.length && (e2 = JTextEncoder$1.decoder(e2), k.content = utils.parse(e2)), m.targetUserInfo = common.formatUser(m.targetUserInfo || {}), utils.extend(k, { name: m.msgType, messageId: m.messageIndex, messageIndex: m.msgIndex, sentTime: m.msgTime, sender: m.targetUserInfo });
    }
    let q = common.formatter.toMsg(f), L = t, P = {};
    r && (r = utils.map(r, (e2) => {
      let { key: t2, value: n2, timestamp: s2, userInfo: o2 } = e2, i2 = common.formatUser(o2);
      return { key: t2, value: n2, user: i2, timestamp: s2 };
    }), P = utils.groupBy(r, ["key"])), o = o || [];
    let V = utils.map(o, (e2) => {
      let { tag: t2, tagName: n2, tagType: s2 } = e2;
      return { id: t2, name: n2, type: s2 };
    }), F = {};
    utils.isEqual(CONVERATION_TYPE.GROUP, T) && (F = common.formatGroupMember(A));
    let H = {};
    utils.isEqual(CONVERATION_TYPE.PRIVATE, T) && !utils.isNull(h) && (H = h);
    let B = { conversationType: T, conversationId: y, conversationTitle: "", conversationPortrait: "", conversationExts: {}, sender: utils.clone(G), groupMember: F, friendAlias: H.friendDisplayName || "", messageId: l, tid: l, sentTime: E, name: u, isSender: utils.isEqual(L.id, a), messageIndex: S, mentionInfo: _, isRead: !!O, readTime: v || 0, isUpdated: q.isUpdated, isMuted: q.isMute, isMass: q.isMass, isStatus: q.isStatus, isStreamMsg: q.isStream, referMsg: k, sentState: MESSAGE_SENT_STATE.SUCCESS, undisturbType: i || 0, unreadIndex: d || 0, flags: f, reactions: P, tags: V, destroyTime: N || 0 };
    utils.isNumber(M) && (B.lifeTimeAfterRead = M), B.isSender && utils.extend(B.sender, L);
    let j = [];
    if (B.isStreamMsg && (j = formatStreams(s)), utils.extend(B, { streams: j }), utils.isInclude([CONVERATION_TYPE.GROUP, CONVERATION_TYPE.PUBLICH], T)) {
      let { groupName: e2, groupPortrait: t2, extFields: n2, groupId: s2, updatedTime: o2 } = R || { extFields: {} };
      n2 = utils.toObject(n2), utils.extend(B, { conversationTitle: e2 || "", conversationPortrait: t2 || "", conversationExts: n2, conversationUpdatedTime: R.updatedTime || 0, unreadCount: c - p, readCount: p });
    }
    if (utils.isEqual(T, CONVERATION_TYPE.PRIVATE) && utils.extend(B, { conversationTitle: G.name, conversationPortrait: G.portrait, conversationExts: G.exts, conversationUpdatedTime: G.updatedTime, conversationUserType: G.userType || 0 }), utils.isInclude([MESSAGE_TYPE.RECALL_INFO, MESSAGE_TYPE.RECALL], u) && (D = utils.rename(D, { msg_id: "messageId", msg_time: "sentTime" })), utils.isEqual(MESSAGE_TYPE.MODIFY, u) && (D = utils.rename(D, { msg_type: "name", msg_content: "content", msg_id: "messageId", msg_seq: "messageIndex", msg_time: "sentTime" })), utils.isEqual(MESSAGE_TYPE.READ_MSG, u)) {
      delete D.index_scopes;
      let { msgs: e2 } = D;
      e2 = utils.map(e2, ({ msg_id: e3 }) => ({ messageId: e3 })), utils.extend(D, { msgs: e2 });
    }
    if (utils.isEqual(MESSAGE_TYPE.READ_GROUP_MSG, u)) {
      let { msgs: e2 } = D;
      e2 = utils.map(e2, ({ msg_id: e3, member_count: t2, read_count: n2 }) => ({ messageId: e3, unreadCount: t2 - n2, readCount: n2 })), utils.extend(D, { msgs: e2 });
    }
    if (utils.isEqual(MESSAGE_TYPE.CLEAR_UNREAD, u)) {
      let { conversations: e2 } = D;
      e2 = utils.map(e2, ({ channel_type: e3, target_id: t2, latest_read_index: n2 }) => ({ conversationType: e3, conversationId: t2, unreadIndex: n2 })), utils.extend(D, { conversations: e2 });
    }
    if (utils.isEqual(MESSAGE_TYPE.COMMAND_UNDISTURB, u)) {
      let { conversations: e2 } = D;
      e2 = utils.map(e2, (e3) => ({ conversationId: e3.target_id, conversationType: e3.channel_type, undisturbType: e3.undisturb_type })), utils.extend(D, { conversations: e2 });
    }
    if (utils.isEqual(MESSAGE_TYPE.COMMAND_TOPCONVERS, u)) {
      let { conversations: e2 } = D;
      e2 = utils.map(e2, (e3) => ({ conversationId: e3.target_id, conversationType: e3.channel_type, isTop: !!e3.is_top })), utils.extend(D, { conversations: e2 });
    }
    if (utils.isEqual(MESSAGE_TYPE.COMMAND_REMOVE_CONVERS, u)) {
      let { conversations: t2 } = D;
      t2 = utils.map(t2, (t3) => ({ conversationId: t3.target_id, conversationType: t3.channel_type, time: e.msgTime })), utils.extend(D, { conversations: t2 });
    }
    if (utils.isEqual(MESSAGE_TYPE.COMMAND_DELETE_MSGS, u)) {
      let t2 = utils.map(D.msgs, (t3) => ({ tid: t3.msg_id, messageId: t3.msg_id, conversationId: e.targetId, conversationType: D.channel_type }));
      D = { conversationId: e.targetId, conversationType: D.channel_type, messages: t2 };
    }
    if (utils.isEqual(MESSAGE_TYPE.CLEAR_MSG, u) && (D = { cleanTime: D.clean_time, conversationType: D.channel_type, conversationId: e.targetId, senderId: D.sender_id }), utils.isEqual(MESSAGE_TYPE.COMMAND_ADD_CONVER, u)) {
      let e2 = D.conversation, { target_id: t2, channel_type: n2, sort_time: s2, sync_time: o2, target_user_info: i2 = {} } = e2, { nickname: r2, user_portrait: a2, ext_fields: d2, updated_time: c2 } = i2;
      D = { conversationId: t2, conversationType: n2, conversationTitle: r2, conversationPortrait: a2, conversationExts: d2, latestMessage: { conversationId: t2, conversationType: n2 }, unreadCount: 0, updatedTime: c2, sortTime: s2, syncTime: o2 };
    }
    if (utils.isEqual(MESSAGE_TYPE.COMMAND_CLEAR_TOTALUNREAD, u) && (D = { clearTime: D.clear_time }), utils.isEqual(MESSAGE_TYPE.COMMAND_ADD_CONVERSATION_TO_TAG, u)) {
      let { tag: e2, tag_name: t2, convers: n2 } = D;
      n2 = n2 || [], n2 = utils.map(n2, (e3) => ({ conversationId: e3.target_id, conversationType: e3.channel_type })), D = { id: e2, name: t2, conversations: n2 };
    }
    if (utils.isEqual(MESSAGE_TYPE.COMMAND_CONVERSATION_TAG_REMOVE, u)) {
      let { tags: e2 } = D;
      e2 = utils.map(e2, (e3) => ({ id: e3.tag })), D = { tags: e2 };
    }
    if (utils.isEqual(MESSAGE_TYPE.COMMAND_REMOVE_CONVERS_FROM_TAG, u)) {
      let { tag: e2, convers: t2 } = D;
      t2 = utils.map(t2, (e3) => ({ conversationId: e3.target_id, conversationType: e3.channel_type })), D = { id: e2, conversations: t2 };
    }
    if (utils.isEqual(MESSAGE_TYPE.COMMAND_MARK_UNREAD, u)) {
      let e2 = D.conversations, t2 = utils.map(e2, (e3) => {
        let { unread_tag: t3, channel_type: n2, target_id: s2 } = e3;
        return { conversationId: s2, conversationType: n2, unreadTag: t3 };
      });
      D = { conversations: t2 };
    }
    if (utils.isEqual(MESSAGE_TYPE.COMMAND_MSG_EXSET, u)) {
      let { channel_type: e2, msg_id: t2, exts: n2 } = D, s2 = utils.map(n2, (e3) => {
        let { is_del: t3, timestamp: n3, key: s3, value: o2, user: i2 } = e3;
        s3 = unescape(s3);
        let r2 = {};
        return i2 && (r2 = { id: i2.user_id, name: i2.nickname, portrait: i2.user_portrait }), { isRemove: !!t3, key: s3, value: o2, timestamp: n3, user: r2 };
      });
      D = { conversationId: y, conversationType: T, messageId: t2, reactions: s2 };
    }
    return utils.extend(B, { content: D }), B;
  }
  async function formatConversations$1(e, t = {}) {
    return await utils.Defer.all(e.map(async (e2) => {
      let { msg: n, targetId: s, unreadCount: o, sortTime: i, topUpdatedTime: r, targetUserInfo: a, groupInfo: d, syncTime: c, undisturbType: m, mentions: p, channelType: l, latestReadIndex: E, latestUnreadIndex: u, isTop: g, unreadTag: T, converTags: y, friendInfo: _ } = e2;
      n || (n = { msgContent: [] });
      let { topic: C, currentUser: S, io: O } = t;
      if (utils.extend(n, { targetId: s }), o = o || 0, T = T || 0, p = p || {}, !utils.isEmpty(p)) {
        let { isMentioned: e3, senders: t2, mentionMsgs: n2 } = p;
        t2 = utils.map(t2, (e4) => common.formatUser(e4)), n2 = utils.map(n2, (e4) => {
          let { senderId: t3, msgId: n3, msgTime: s2, mentionType: o2 } = e4;
          return { senderId: t3, messageId: n3, sentTime: s2, mentionType: o2 };
        }), p = { isMentioned: e3, senders: t2, msgs: n2, count: n2.length };
      }
      let f = {};
      if (utils.isEqual(n.msgContent.length, 0) || (f = await msgFormat(n, { currentUser: S, io: O })), utils.isEqual(l, CONVERATION_TYPE.GROUP)) {
        d = d || { extFields: {} };
        let { groupName: e3, groupPortrait: t2, extFields: n2, groupId: s2, updatedTime: o2 } = d;
        n2 = utils.toObject(n2), utils.extend(f, { conversationTitle: e3 || "", conversationPortrait: t2 || "", conversationExts: n2, conversationUpdatedTime: o2 || 0 }), GroupCacher.set(s2, d);
      }
      if (utils.isEqual(l, CONVERATION_TYPE.PRIVATE)) {
        a = a || { extFields: {} };
        let { userPortrait: e3, nickname: t2, extFields: n2, userId: s2, updatedTime: o2, userType: i2 } = a;
        n2 = utils.toObject(n2), utils.extend(f, { conversationTitle: t2 || "", conversationPortrait: e3 || "", conversationExts: n2, conversationUpdatedTime: o2 || 0, conversationUserType: i2 || 0 }), UserCacher.set(s2, a);
      }
      let { conversationTitle: I, conversationPortrait: R, conversationExts: A, conversationUpdatedTime: N, conversationUserType: M } = f;
      y = y || [];
      let v = utils.map(y, (e3) => {
        let { tag: t2, tagName: n2, tagType: s2 } = e3;
        return { id: t2, name: n2, type: s2 };
      });
      return utils.isNull(_) && (_ = { friendDisplayName: "" }), { conversationType: l, conversationId: s, unreadCount: o, sortTime: i, topUpdatedTime: r || 0, latestMessage: f, conversationTitle: I, conversationPortrait: R, conversationUpdatedTime: N, conversationUserType: M, conversationExts: A, conversationAlias: _.friendDisplayName, mentions: p, syncTime: c, undisturbType: m || 0, latestReadIndex: E, latestUnreadIndex: u, unreadTag: T, tags: v, isTop: !!g };
    }));
  }
  function formatRTCRoom(e) {
    let { roomId: t, roomType: n, members: s, attachedConver: o } = e;
    s = utils.map(s, (e2) => {
      let { member: t2, rtcState: n2, cameraEnable: s2, micEnable: o2, callTime: i2, connectTime: r, hangupTime: a, inviter: d } = e2;
      return t2 = common.formatUser(t2), d = common.formatUser(d), { member: t2, rtcState: n2, cameraEnable: s2, micEnable: o2, callTime: i2, connectTime: r, hangupTime: a, inviter: d };
    });
    let i = {};
    return o && (i = { conversationId: o.targetId, conversationType: o.channelType, subChannel: o.subChannel }), { room: { id: t, type: n }, members: s, attachedConversation: i };
  }
  function formatStreams(e) {
    let t = utils.map(e, (e2) => formatStream(e2));
    return t;
  }
  function formatStream(e) {
    let { event: t, subSeq: n, partialContent: s } = e, o = "";
    return s && 0 < s.length && (o = JTextEncoder$1.decoder(s), o = utils.parse(o)), { event: t, seq: n, content: o };
  }
  async function searchMsgsFormat(e, { currentUser: t, io: n }) {
    return e = await utils.Defer.all(utils.map(e, async (e2) => {
      let { highlightText: s, msg: o, score: i } = e2;
      return { highlightText: s, matchCount: i, message: await msgFormat(e2, { currentUser: t, io: n }) };
    })), e;
  }
  async function searchConversationFormat(e, { currentUser: t, io: n }) {
    let { targetId: s, channelType: o, items: i, maxScore: r } = e;
    return { conversationId: s, conversationType: o, items: await searchMsgsFormat(i, { currentUser: t, io: n }), matchCount: r };
  }
  var tools$1 = { msgFormat, formatConversations: formatConversations$1, formatRTCRoom, formatStreams, searchConversationFormat };
  async function getQueryAckBody(e, { cache: t, currentUser: n, io: s }) {
    let o = $root.lookup("codec.QueryAckMsgBody"), i = o.decode(e), { index: r, data: a, code: d, timestamp: c } = i, { topic: m, targetId: p } = t.get(r), l = {};
    return utils.isInclude([COMMAND_TOPICS.HISTORY_MESSAGES, COMMAND_TOPICS.SYNC_MESSAGES, COMMAND_TOPICS.GET_MSG_BY_IDS, COMMAND_TOPICS.GET_MERGE_MSGS], m) && (l = await getMessagesHandler(r, a, { currentUser: n, io: s })), utils.isEqual(m, COMMAND_TOPICS.SYNC_CHATROOM_MESSAGES) && (l = await getChatroomMsgsHandler(r, a, { currentUser: n, io: s })), utils.isEqual(m, COMMAND_TOPICS.SYNC_CHATROOM_ATTRS) && (l = getChatroomAttrsHandler(r, a, { targetId: p })), utils.isInclude([COMMAND_TOPICS.CONVERSATIONS, COMMAND_TOPICS.PUBLIC_CONVERSATIONS, COMMAND_TOPICS.SYNC_CONVERSATIONS, COMMAND_TOPICS.QUERY_TOP_CONVERSATIONS], m) && (l = await getConversationsHandler(r, a, { topic: m, currentUser: n, io: s })), utils.isEqual(m, COMMAND_TOPICS.GET_CONVERSATION) && (l = await getConversationHandler(r, a, { currentUser: n, io: s })), utils.isEqual(m, COMMAND_TOPICS.GET_UNREAD_TOTLAL_CONVERSATION) && (l = getTotalUnread(r, a)), utils.isEqual(m, COMMAND_TOPICS.GET_READ_MESSAGE_DETAIL) && (l = getMessageReadDetails(r, a)), utils.isEqual(m, COMMAND_TOPICS.GET_MENTION_MSGS) && (l = await getMentionMessages(r, a, { currentUser: n, io: s })), utils.isEqual(m, COMMAND_TOPICS.GET_FILE_TOKEN) && (l = getFileToken(r, a)), utils.isEqual(m, COMMAND_TOPICS.GET_USER_INFO) && (l = getUserInfo(r, a)), utils.isEqual(m, COMMAND_TOPICS.GET_ALL_DISTURB) && (l = getAllDisturb(r, a)), utils.isInclude([COMMAND_TOPICS.REMOVE_CHATROOM_ATTRIBUTES, COMMAND_TOPICS.SET_CHATROOM_ATTRIBUTES], m) && (l = getChatroomSetAttrs(r, a)), utils.isEqual(m, COMMAND_TOPICS.GET_FIRST_UNREAD_MSG) && (l = await getMessage(r, a, { currentUser: n, io: s })), utils.isEqual(m, COMMAND_TOPICS.TAG_QUERY) && (l = getConversationTags(r, a)), utils.isEqual(m, COMMAND_TOPICS.BATCH_TRANSLATE) && (l = getBatchTranslate(r, a)), utils.isEqual(m, COMMAND_TOPICS.GET_TOP_MSG) && (l = await getTopMessage(r, a, { currentUser: n, io: s })), utils.isEqual(m, COMMAND_TOPICS.MSG_QRY_FAVORITE) && (l = await getFavtoriteMsgs(r, a, { currentUser: n, io: s })), utils.isInclude([COMMAND_TOPICS.RTC_ACCEPT, COMMAND_TOPICS.RTC_INVITE], m) && (l = getRTCAuth(r, a)), utils.isInclude([COMMAND_TOPICS.RTC_CREATE_ROOM, COMMAND_TOPICS.RTC_JOIN_ROOM, COMMAND_TOPICS.RTC_QRY_ROOM], m) && (l = getRTCRoom(r, a)), utils.isEqual(m, COMMAND_TOPICS.MSG_CONVERSATION_SEARCH) && (l = await getConversationSearch(r, a, { currentUser: n, io: s })), utils.isEqual(m, COMMAND_TOPICS.MSG_GLOBAL_SEARCH) && (l = await getGlobalSearch(r, a, { currentUser: n, io: s })), utils.isEqual(m, COMMAND_TOPICS.TAG_CREATE) && (l = await getCreateTagHandler(r, a, { currentUser: n, io: s })), utils.isInclude([COMMAND_TOPICS.GET_USER_STATUS, COMMAND_TOPICS.SUB_USER_STATUS], m) && (l = await getUserStatus(r, a, { currentUser: n, io: s })), l = utils.extend(l, { code: d, timestamp: c, index: r }), l;
  }
  async function getFavtoriteMsgs(e, t, { currentUser: n, io: s }) {
    let o = $root.lookup("codec.FavoriteMsgs"), i = o.decode(t), { items: r, offset: a } = i;
    r || (r = []);
    let d = await utils.Defer.all(utils.map(r, async (e2) => {
      let { createdTime: t2, msg: o2 } = e2, i2 = await tools$1.msgFormat(o2, { currentUser: n, io: s });
      return { createdTime: t2, message: i2 };
    }));
    return { index: e, list: d, offset: a };
  }
  async function getTopMessage(e, t, { currentUser: n, io: s }) {
    let o = $root.lookup("codec.TopMsg"), i = o.decode(t), { msg: r, operator: a, createdTime: d = 0 } = i, c = {};
    return r && (c = await tools$1.msgFormat(i.msg, { currentUser: n, io: s }), a = common.formatUser(i.operator)), { index: e, message: c, operator: a, createdTime: d };
  }
  function getBatchTranslate(e, t) {
    let n = $root.lookup("codec.TransReq"), s = n.decode(t);
    return { index: e, trans: s };
  }
  function getRTCAuth(e, t) {
    let n = $root.lookup("codec.RtcAuth"), s = n.decode(t);
    return { index: e, auth: s };
  }
  function getChatroomSetAttrs(e, t) {
    let n = $root.lookup("codec.ChatAttBatchResp"), { attResps: s } = n.decode(t), o = [], i = [];
    return utils.forEach(s, (e2) => {
      let { code: r = 0, key: t2, attTime: n2, msgTime: s2 } = e2, a = { code: r, key: t2, updateTime: n2, messageTime: s2 };
      if (utils.isEqual(r, ErrorType.COMMAND_SUCCESS.code)) o.push(a);
      else {
        let e3 = common.getError(r);
        utils.extend(a, e3), i.push(a);
      }
    }), { index: e, success: o, fail: i };
  }
  async function getMentionMessages(e, t, { currentUser: n, io: s }) {
    let o = $root.lookup("codec.QryMentionMsgsResp"), { mentionMsgs: i, isFinished: r } = o.decode(t), a = await utils.Defer.all(utils.map(i, async (e2) => await tools$1.msgFormat(e2, { currentUser: n, io: s })));
    return { index: e, msgs: a, isFinished: r };
  }
  function getFileToken(e, t) {
    let n = $root.lookup("codec.QryUploadTokenResp"), s = n.decode(t), { ossType: o } = s, i = { type: o };
    if (utils.isEqual(o, UPLOAD_TYPE.QINIU)) {
      let { qiniuCred: e2 } = s;
      utils.extend(i, e2);
    }
    if (utils.isEqual(o, UPLOAD_TYPE.ALI)) {
      let { preSignResp: e2 } = s;
      utils.extend(i, e2);
    }
    if (utils.isEqual(o, UPLOAD_TYPE.S3) || utils.isEqual(o, UPLOAD_TYPE.MINIO)) {
      let { preSignResp: e2 } = s;
      utils.extend(i, e2);
    }
    return { index: e, cred: i };
  }
  function getUserInfo(e, t) {
    let n = $root.lookup("codec.UserInfo"), s = n.decode(t);
    return { index: e, user: s };
  }
  function getAllDisturb(e, t) {
    let n = $root.lookup("codec.UserUndisturb"), s = n.decode(t), { timezone: o, rules: i = [] } = s, r = s.switch ? UNDISTURB_TYPE.UNDISTURB : UNDISTURB_TYPE.DISTURB, a = [];
    return utils.forEach(i, ({ start: e2, end: t2 }) => {
      a.push({ start: e2, end: t2 });
    }), { index: e, type: r, timezone: o, times: a };
  }
  function getMessageReadDetails(e, t) {
    let n = $root.lookup("codec.QryReadDetailResp"), { readCount: s, memberCount: o, readMembers: i, unreadMembers: r } = n.decode(t);
    return i = utils.map(i, (e2) => ({ member: common.formatUser(e2.member), readTime: e2.time })), r = utils.map(r, (e2) => ({ member: common.formatUser(e2.member), readTime: e2.time })), { index: e, readCount: s, unreadCount: o - s, readMembers: i, unreadMembers: r };
  }
  function getTotalUnread(e, t) {
    let n = $root.lookup("codec.QryTotalUnreadCountResp"), { totalCount: s } = n.decode(t);
    return { index: e, count: s };
  }
  async function getConversationHandler(e, t, n = {}) {
    let s = $root.lookup("codec.Conversation"), o = s.decode(t), i = await tools$1.formatConversations([o], n), r = i[0] || {};
    return { conversation: r, index: e };
  }
  async function getConversationsHandler(e, t, n = {}) {
    let s = $root.lookup("codec.QryConversationsResp"), { conversations: o, isFinished: i } = s.decode(t);
    return o = await tools$1.formatConversations(o, n), { conversations: o, isFinished: i, index: e };
  }
  function getChatroomAttrsHandler(e, t, { targetId: n }) {
    let s = $root.lookup("codec.SyncChatroomAttResp"), o = s.decode(t), { atts: i } = o;
    return i = utils.map(i, (e2) => {
      let { key: t2, value: n2, attTime: s2, userId: o2, optType: i2 } = e2;
      return { key: t2, value: n2, updateTime: s2, userId: o2, type: i2 };
    }), { attrs: i, chatroomId: n, index: e };
  }
  function getConversationTags(e, t) {
    let n = $root.lookup("codec.UserConverTags"), s = n.decode(t), { tags: o } = s;
    return o = utils.map(o, (e2) => {
      let { tag: t2, tagName: n2, tagType: s2, tagOrder: o2 } = e2;
      return { id: t2, name: n2, type: s2, order: o2 || 0 };
    }), { tags: o, index: e };
  }
  async function getCreateTagHandler(e, t, { currentUser: n, io: s }) {
    let o = $root.lookup("codec.UserConverTags"), i = o.decode(t), { tags: r } = i;
    return { tags: r, index: e };
  }
  async function getChatroomMsgsHandler(e, t, { currentUser: n, io: s }) {
    let o = $root.lookup("codec.SyncChatroomMsgResp"), i = o.decode(t), { msgs: r } = i, a = await utils.Defer.all(utils.map(r, async (e2) => await tools$1.msgFormat(e2, { currentUser: n, io: s })));
    return { messages: a, index: e };
  }
  async function getMessage(e, t, { currentUser: n, io: s }) {
    let o = $root.lookup("codec.DownMsg"), i = o.decode(t);
    if (!i.msgId) return { index: e, msg: {} };
    let r = await tools$1.msgFormat(i, { currentUser: n, io: s });
    return { index: e, msg: r };
  }
  async function getMessagesHandler(e, t, { currentUser: n, io: s }) {
    let o = $root.lookup("codec.DownMsgSet"), i = o.decode(t), { isFinished: r, msgs: a, targetUserInfo: d, groupInfo: c } = i, m = await utils.Defer.all(utils.map(a, async (e2) => {
      d && utils.extend(e2, { targetUserInfo: d }), c && utils.extend(e2, { groupInfo: c });
      let t2 = await tools$1.msgFormat(e2, { currentUser: n, io: s });
      return t2;
    }));
    return { isFinished: r, messages: m, index: e };
  }
  function getRTCRoom(e, t) {
    let n = $root.lookup("codec.RtcRoom"), s = n.decode(t);
    return { room: tools$1.formatRTCRoom(s) };
  }
  async function getConversationSearch(e, t, { currentUser: n, io: s }) {
    let o = $root.lookup("codec.SearchMsgsResp"), i = o.decode(t), r = await tools$1.searchConversationFormat(i, { currentUser: n, io: s });
    return { searchResult: r, index: e };
  }
  async function getGlobalSearch(e, t, { currentUser: n, io: s }) {
    let o = $root.lookup("codec.QryGlobalSearchResp"), i = o.decode(t), { maxScore: r, items: a } = i, d = await utils.Defer.all(utils.map(a, async (e2) => await tools$1.searchConversationFormat(e2, { currentUser: n, io: s }))), c = { matchCount: r, items: d };
    return { searchResult: c, index: e };
  }
  async function getUserStatus(e, t, { currentUser: n, io: s }) {
    let o = $root.lookup("codec.UserStatusList"), i = o.decode(t), { items: r } = i;
    r = r || [];
    let a = utils.map(r, (e2) => {
      let { userId: t2, onlineStatus: n2 } = e2;
      n2 = n2 || {};
      let s2 = n2.isOnline ? USER_STATUS.ONLINE : USER_STATUS.OFFLINE;
      return { userId: t2, status: s2 };
    });
    return { users: a, index: e };
  }
  async function getPublishMsgBody(e, { currentUser: t, io: n }) {
    let s = $root.lookup("codec.PublishMsgBody"), o = s.decode(e), { targetId: i, data: r, topic: a, timestamp: d, index: c } = o, m = {}, p = SIGNAL_NAME.CMD_RECEIVED;
    if (utils.isEqual(a, COMMAND_TOPICS.NTF)) {
      let e2 = $root.lookup("codec.Notify"), t2 = e2.decode(r), { syncTime: n2, type: s2, chatroomId: o2 } = t2;
      m = { topic: a, receiveTime: n2, type: s2, targetId: o2 }, p = SIGNAL_NAME.S_NTF;
    } else if (utils.isEqual(a, COMMAND_TOPICS.MSG)) {
      let e2 = $root.lookup("codec.DownMsg"), s2 = e2.decode(r);
      m = await tools$1.msgFormat(s2, { currentUser: t, io: n });
    } else if (utils.isEqual(a, COMMAND_TOPICS.CHATROOM_USER_NTF)) {
      let e2 = $root.lookup("codec.ChrmEvent"), t2 = e2.decode(r), { chatId: n2, eventTime: s2, eventType: o2, userId: i2 } = t2;
      m = { chatroomId: n2, time: s2, type: o2, userId: i2 }, p = SIGNAL_NAME.S_CHATROOM_USER_NTF;
    } else if (utils.isEqual(a, COMMAND_TOPICS.RTC_INVITE_EVENT)) {
      let e2 = $root.lookup("codec.RtcInviteEvent"), t2 = e2.decode(r), { room: n2, inviteType: s2, targetUsers: i2 = [], user: o2 } = t2;
      o2 = common.formatUser(o2 || {});
      let a2 = utils.map(i2, (e3) => common.formatUser(e3)), { roomId: d2, roomType: c2, members: l, ext: E, rtcMediaType: u, attachedConver: g } = n2, T = {};
      g && (T = { conversationType: g.channelType, conversationId: g.targetId, subChannel: g.subChannel || "" }), l = l || [], l = utils.map(l, ({ member: e3, rtcState: t3 }) => (e3 = common.formatUser(e3), utils.extend(e3, { status: t3 }), e3)), m = { roomId: d2, roomType: c2, eventType: s2, user: o2, members: a2, existsMembers: l, mediaType: u, ext: E || "", attachedConversation: T }, p = SIGNAL_NAME.S_RTC_INVITE_NTF;
    } else if (utils.isEqual(a, COMMAND_TOPICS.RTC_ROOM_EVENT)) {
      let e2 = $root.lookup("codec.RtcRoomEvent"), t2 = e2.decode(r), { roomEventType: n2, members: s2, room: o2, reason: i2 } = t2;
      s2 = s2 || [], s2 = utils.map(s2, ({ member: e3, rtcState: t3 }) => (e3 = common.formatUser(e3), utils.extend(e3, { status: t3 }), e3));
      let { owner: a2 } = o2;
      a2 = common.formatUser(a2 || {}), o2.owner = a2, m = { roomEventType: n2, room: o2, members: s2, reason: i2 }, p = SIGNAL_NAME.S_RTC_ROOM_EVENT;
    } else if (utils.isEqual(a, COMMAND_TOPICS.STREAM_MSG)) {
      let e2 = $root.lookup("codec.StreamDownMsg"), t2 = e2.decode(r), { channelType: n2, targetId: s2, msgId: o2, msgItems: i2 } = t2, a2 = tools$1.formatStreams(i2);
      m = { conversationId: s2, conversationType: n2, messageId: o2, streams: a2 }, p = SIGNAL_NAME.S_STREAM_EVENT;
    } else ;
    return utils.extend(m, { ackIndex: c }), { _msg: m, _name: p };
  }
  function Decoder(e, t) {
    let n = $root.lookup("codec.ImWebsocketMsg"), s = async (s2) => {
      let o = n.decode(new Uint8Array(s2)), i = {}, r = "", { cmd: a, payload: d } = o, c = e.get(STORAGE.CRYPTO_RANDOM), m = common.decrypto(d, c), p = null, l = t.getCurrentUser();
      switch (a) {
        case SIGNAL_CMD.CONNECT_ACK:
          p = $root.lookup("codec.ConnectAckMsgBody");
          let n2 = p.decode(m);
          i = utils.extend(i, { ack: n2, index: CONNECT_ACK_INDEX, extra: n2.ext }), r = SIGNAL_NAME.S_CONNECT_ACK;
          break;
        case SIGNAL_CMD.PUBLISH_ACK:
          p = $root.lookup("codec.PublishAckMsgBody");
          let s3 = p.decode(m), { index: o2, msgId: a2, timestamp: d2, code: c2, msgIndex: E, memberCount: u, modifiedMsg: g } = s3;
          if (g) {
            let { msgContent: e2, msgType: t2 } = g;
            if (e2 && 0 < e2.length) {
              let n3 = new TextDecoder().decode(e2);
              g = { msgContent: utils.parse(n3), msgType: t2 };
            }
          }
          i = { messageId: a2, sentTime: d2, index: o2, isSender: true, code: c2, msgIndex: E, memberCount: u, modifiedMsg: g };
          break;
        case SIGNAL_CMD.PUBLISH:
          l = t.getCurrentUser();
          let { _msg: T, _name: y } = await getPublishMsgBody(m, { currentUser: l, io: t });
          r = y, i = T;
          break;
        case SIGNAL_CMD.QUERY_ACK:
          l = t.getCurrentUser(), i = await getQueryAckBody(m, { cache: e, currentUser: l, io: t }), r = SIGNAL_NAME.S_QUERY_ACK;
          break;
        case SIGNAL_CMD.PONG:
          i = { index: PONG_INDEX }, r = SIGNAL_NAME.S_PONG;
          break;
        case SIGNAL_CMD.DISCONNECT:
          p = $root.lookup("codec.DisconnectMsgBody");
          let _ = p.decode(m);
          i = utils.extend(i, { extra: _.ext, code: _.code });
      }
      return { cmd: a, result: i, name: r };
    };
    return { decode: s };
  }
  var detect = (e, t, n = {}) => {
    function s() {
      utils.forEach(o, (e2) => {
        e2.abort();
      }), o = [];
    }
    let o = [], i = "", r = [];
    utils.forEach(e, (a) => {
      let { http: d } = utils.getProtocol(a);
      a = a.replace(/http:\/\/|https:\/\/|file:\/\/|wss:\/\/|ws:\/\//g, "");
      let c = `${d}//${a}/health`, m = jrequest.requestNormal(c, n, { success: function(e2, n2) {
        if (utils.isEmpty(i)) {
          let { responseURL: e3 } = n2;
          i = e3.replace(/(\/health)/g, ""), t(i), s();
        }
      }, fail: function(n2) {
        r.push(n2), utils.isEqual(r.length, e.length) && t(i, n2);
      } });
      o.push(m);
    });
  };
  var getNavis = (e, t, n) => {
    function s() {
      utils.forEach(i, (e2) => {
        e2.abort();
      }), i = [];
    }
    let { logger: o } = t;
    o.info({ tag: LOG_MODULE.NAV_START, urls: e });
    let i = [], r = false, a = [], { appkey: d, token: c } = t, m = common.getTokenKey(d, c), p = Storage.get(m);
    utils.isEmpty(p) || Storage.setPrefix(`${d}_${p}`);
    let l = common.getNaviStorageKey(d, p), E = Storage.get(l);
    return utils.isEmpty(E) ? void utils.forEach(e, (t2) => {
      let p2 = t2.replace(/http:\/\/|https:\/\/|file:\/\//g, ""), { http: E2 } = utils.getProtocol(t2);
      p2 = `${E2}//${p2}/navigator/general`;
      let u = { headers: { "x-appkey": d, "x-token": c } }, g = jrequest.requestNormal(p2, u, { success: function(e2, t3) {
        if (!r) {
          let { responseURL: i2 } = t3, a2 = i2.replace(/(\/navigator\/general)/g, "");
          r = true;
          let { code: c2, data: p3 = {} } = e2, { servers: E3, user_id: u2 } = p3, g2 = { servers: E3, userId: u2, code: c2, url: a2 };
          utils.isEmpty(E3) || (Storage.set(m, u2), Storage.setPrefix(`${d}_${u2}`), l = common.getNaviStorageKey(), Storage.set(l, g2), o.info({ tag: LOG_MODULE.NAV_REQEST, remote: g2 })), n(g2), s();
        }
      }, fail: function(t3) {
        a.push(t3), utils.isEqual(a.length, e.length) && n(t3.result);
      } });
      i.push(g);
    }) : (o.info({ tag: LOG_MODULE.NAV_REQEST, local: E }), n(E));
  };
  var Network = { detect, getNavis };
  function Consumer() {
    let e = [], t = false, n = false, s = (t2, n2) => n2 ? e.unshift(t2) : void e.push(t2), o = (s2) => {
      if (n) return;
      n = true, t = utils.isEqual(e.length, 0);
      let i = e.shift(), r = { item: i }, a = () => {
        n = false, o(s2);
      };
      t ? n = false : s2(r, a);
    };
    return { consume: o, produce: s };
  }
  function MessageSyncer(e, t, n, { logger: s }) {
    let o = Consumer(), i = (i2) => {
      function r(s2, o2) {
        let { msg: i3 } = s2, r2 = common.updateSyncTime({ ...i3, io: n });
        if (r2) {
          let { msgIndex: n2, ackIndex: s3 } = i3, o3 = { msgIndex: n2, ackIndex: s3 };
          e(SIGNAL_CMD.PUBLISH_ACK, o3), t.emit(SIGNAL_NAME.CMD_RECEIVED, i3);
        }
        o2();
      }
      function a(i3, r2) {
        let { user: a2, msg: d2, name: c, $message: m } = i3, p = Storage.get(STORAGE.SYNC_RECEIVED_MSG_TIME).time || 1700927161470, l = Storage.get(STORAGE.SYNC_SENT_MSG_TIME).time || 1700927161470;
        if (p >= d2.receiveTime) return s.info({ tag: LOG_MODULE.MSG_SYNC, syncReceiveTime: p, msg: d2 }), r2();
        let E = { userId: a2.id, syncTime: p, containsSendBox: true, sendBoxSyncTime: l, topic: COMMAND_TOPICS.SYNC_MESSAGES };
        e(SIGNAL_CMD.QUERY, E, ({ isFinished: e2, messages: a3, code: c2 }) => {
          if (a3 = a3 || [], s.info({ tag: LOG_MODULE.MSG_SYNC, data: E, msg: d2, code: c2, count: a3.length }), !utils.isEqual(c2, ErrorType.COMMAND_SUCCESS.code)) return r2();
          let p2 = [];
          utils.forEach(a3, (e3, t2) => {
            let { flags: n2, sentTime: s2, isSender: o2 } = e3, i4 = common.formatter.toMsg(n2);
            i4.isStorage && p2.push(e3);
          }), m.insertBatchMsgs({ msgs: utils.clone(p2) }).then(() => {
            utils.forEach(a3, (s3, o2) => {
              let { sentTime: i4, isSender: r3 } = s3, d3 = common.updateSyncTime({ sentTime: i4, isSender: r3, io: n });
              if (d3) {
                let n2 = e2 && utils.isEqual(a3.length - 1, o2);
                t.emit(SIGNAL_NAME.CMD_RECEIVED, [s3, n2]);
              }
            });
            let s2 = !e2;
            s2 && o.produce(i3, s2), r2();
          });
        });
      }
      function d(n2, i3) {
        let { user: r2, name: a2, time: d2, $conversation: c } = n2, m = Storage.get(STORAGE.SYNC_CONVERSATION_TIME).time || 0;
        if (m > d2) return s.info({ tag: LOG_MODULE.CONV_SYNC, syncTime: m, time: d2 }), i3();
        let p = { userId: r2.id, syncTime: m, topic: COMMAND_TOPICS.SYNC_CONVERSATIONS, count: 200 };
        e(SIGNAL_CMD.QUERY, p, (e2) => {
          let { isFinished: r3, conversations: a3, code: d3 } = e2;
          if (s.info({ tag: LOG_MODULE.CONV_SYNC, data: p, code: d3, count: a3.length }), !utils.isEqual(d3, ErrorType.COMMAND_SUCCESS.code)) return t.emit(SIGNAL_NAME.CMD_SYNC_CONVERSATION_FINISHED, {}), i3();
          let l = a3.length, E = a3[l - 1] || { syncTime: 0 }, { syncTime: u } = E;
          u > m && (Storage.set(STORAGE.SYNC_CONVERSATION_TIME, { time: u }), n2 = utils.extend(n2, { time: u })), a3 = utils.clone(a3), a3 = a3.reverse(), c._batchInsertConversations({ conversations: a3, syncTime: u }).then((e3) => {
            t.emit(SIGNAL_NAME.CMD_SYNC_CONVERSATIONS_PROGRESS, e3);
            let s2 = !r3;
            s2 ? o.produce(n2, s2) : t.emit(SIGNAL_NAME.CMD_SYNC_CONVERSATION_FINISHED, {}), i3();
          });
        });
      }
      o.produce(i2), o.consume(({ item: e2 }, t2) => {
        let { name: n2 } = e2;
        utils.isEqual(n2, SIGNAL_NAME.CMD_RECEIVED) && r(e2, t2), utils.isEqual(n2, SIGNAL_NAME.S_SYNC_CONVERSATION_NTF) && d(e2, t2), utils.isEqual(n2, SIGNAL_NAME.S_NTF) && a(e2, t2);
      });
    };
    return { exec: i };
  }
  var chatroomCacher = Cache();
  var chatroomCacher$1 = { set: (e, t) => {
    let n = chatroomCacher.get(e), { msgs: s = [] } = t;
    200 <= s.length && (s.shift(0), t = utils.extend(t, { msgs: s })), n = utils.extend(n, t), chatroomCacher.set(e, n);
  }, get: (e) => {
    let t = chatroomCacher.get(e);
    return t;
  }, remove: (e) => {
    chatroomCacher.remove(e);
  }, getAll: () => chatroomCacher.getAll() };
  function ChatroomSyncer(e, t, n, { logger: s }) {
    let o = Consumer(), i = (n2) => {
      function i2(e2, t2) {
        let { msg: n3 } = e2, o2 = chatroomCacher$1.get(n3.targetId), { isJoined: i3 } = o2;
        s.info({ tag: LOG_MODULE.MSG_SYNC, ...e2, isJoined: i3 }), i3 ? (utils.isEqual(n3.type, NOTIFY_TYPE.CHATROOM) && a(e2, t2), utils.isEqual(n3.type, NOTIFY_TYPE.CHATROOM_DESTORY) && r(e2, t2)) : t2();
      }
      function r(e2, n3) {
        let { msg: s2 } = e2, o2 = s2.targetId;
        t.emit(SIGNAL_NAME.CMD_CHATROOM_DESTROY, { id: o2 }), n3();
      }
      function a(n3, o2) {
        let { msg: i3 } = n3, r2 = i3.targetId, a2 = d(r2);
        if (a2 >= i3.receiveTime && 0 < i3.receiveTime) return s.info({ tag: LOG_MODULE.MSG_SYNC, syncTime: a2, msg: i3 }), o2();
        if (i3.isNotSync) return s.info({ tag: LOG_MODULE.MSG_SYNC, syncTime: a2, msg: i3 }), c(i3.targetId, i3.receiveTime), o2();
        let m = i3.count || 50, p = { syncTime: a2, chatroomId: r2, count: m, topic: COMMAND_TOPICS.SYNC_CHATROOM_MESSAGES };
        e(SIGNAL_CMD.QUERY, p, ({ messages: e2, code: n4 }) => {
          if (e2 = e2 || [], s.info({ tag: LOG_MODULE.MSG_SYNC, data: p, msg: i3, code: n4, count: e2.length }), !utils.isEqual(n4, ErrorType.COMMAND_SUCCESS.code)) return o2();
          let { msgs: a3 = [] } = chatroomCacher$1.get(r2);
          utils.forEach(e2, (e3) => {
            c(e3.conversationId, e3.sentTime);
            let { messageId: n5 } = e3, s2 = utils.isInclude(a3, n5);
            s2 || (a3.push(n5), t.emit(SIGNAL_NAME.CMD_RECEIVED, [e3]));
          }), chatroomCacher$1.set(r2, { msgs: a3 }), o2();
        });
      }
      function d(e2) {
        let t2 = chatroomCacher$1.get(e2);
        return t2.syncMsgTime || 0;
      }
      function c(e2, t2) {
        let n3 = d(e2);
        t2 > n3 && chatroomCacher$1.set(e2, { syncMsgTime: t2 });
      }
      o.produce(n2), o.consume(({ item: e2 }, t2) => {
        let { name: n3 } = e2;
        utils.isEqual(n3, SIGNAL_NAME.S_NTF) && i2(e2, t2);
      });
    };
    return { exec: i };
  }
  function ChatroomAttSyncer(e, t, n, { logger: s }) {
    let o = Consumer(), i = (n2) => {
      function i2(e2, t2) {
        s.info({ tag: LOG_MODULE.MSG_SYNC, ...e2 });
        let { msg: n3 } = e2, o2 = chatroomCacher$1.get(n3.targetId), { isJoined: i3 } = o2;
        utils.isEqual(n3.type, NOTIFY_TYPE.CHATROOM_ATTR) && i3 && r(e2, t2);
      }
      function r(n3, o2) {
        let { msg: i3 } = n3, r2 = i3.targetId, c = a(r2);
        if (c >= i3.receiveTime && 0 < i3.receiveTime) return o2();
        let m = { syncTime: c, chatroomId: r2, targetId: r2, topic: COMMAND_TOPICS.SYNC_CHATROOM_ATTRS };
        e(SIGNAL_CMD.QUERY, m, (e2) => {
          let { code: n4, attrs: r3, chatroomId: a2 } = e2;
          return r3 = r3 || [], s.info({ tag: LOG_MODULE.MSG_SYNC, data: m, msg: i3, code: n4, count: r3.length }), utils.isEqual(n4, ErrorType.COMMAND_SUCCESS.code) ? void (utils.forEach(r3, (e3) => {
            d(a2, e3.updateTime);
          }), t.emit(SIGNAL_NAME.CMD_CHATROOM_ATTR_RECEIVED, { attrs: r3, chatroomId: a2 }), o2()) : o2();
        });
      }
      function a(e2) {
        let t2 = chatroomCacher$1.get(e2);
        return t2.syncAttTime || 0;
      }
      function d(e2, t2) {
        let n3 = a(e2);
        t2 > n3 && chatroomCacher$1.set(e2, { syncAttTime: t2 });
      }
      o.produce(n2), o.consume(({ item: e2 }, t2) => {
        let { name: n3 } = e2;
        utils.isEqual(n3, SIGNAL_NAME.S_NTF) && i2(e2, t2);
      });
    };
    return { exec: i };
  }
  function TagSyncer(e, t, n, { logger: s }) {
    let o = ({ $conversation: e2 }) => {
      let { id: s2 } = n.getCurrentUser(), o2 = { topic: COMMAND_TOPICS.TAG_QUERY, userId: s2 };
      n.sendCommand(SIGNAL_CMD.QUERY, o2, (n2) => {
        let { code: s3, tags: o3 } = n2;
        utils.isEqual(ErrorType.COMMAND_SUCCESS.code, s3) && (utils.map(o3, (e3) => {
          let t2 = CONVERSATION_TAG[e3.id] || {};
          return utils.extend(e3, t2), e3;
        }), e2._batchInsertTags(o3).then((e3) => {
          t.emit(SIGNAL_NAME.CMD_SYNC_TAG_FINISHED, e3);
        }));
      });
    };
    return { exec: o };
  }
  function Timer(e = {}) {
    let t = { timeout: 6e4 };
    utils.extend(t, e);
    let { timeout: n } = t, s = 0, o = utils.noop, i = (e2) => {
      o = e2, s = setInterval(() => {
        o();
      }, n);
    }, r = () => {
      clearInterval(s);
    }, a = () => {
      r(), i(o);
    };
    return { resume: i, pause: r, reset: a };
  }
  function Counter(e = {}) {
    let t = { timeout: 9e3 };
    utils.extend(t, e);
    let { timeout: n } = t, s = 0, o = (e2) => {
      s = setTimeout(() => {
        e2(t);
      }, n);
    }, i = () => {
      clearTimeout(s);
    };
    return { start: o, clear: i };
  }
  var VERSION = "1.9.17";
  var WebWS = WebSocket;
  function UniWS(e) {
    let t = { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 }, n = { readyState: t.CONNECTING, onopen: () => {
    }, onclose: () => {
    }, onerror: () => {
    }, onmessage: () => {
    } }, s = uni.connectSocket({ url: e, complete: () => {
    } });
    return s.onOpen(() => {
      n.readyState = t.OPEN, n.onopen();
    }), s.onClose(() => {
      n.readyState = t.CLOSED, n.onclose();
    }), s.onError(() => {
      n.readyState = t.CLOSED, n.onerror();
    }), s.onMessage((e2) => {
      n.onmessage(e2);
    }), n.send = (e2) => {
      s.send({ data: e2 });
    }, n.close = () => {
      s.close();
    }, n;
  }
  var JWebSocket = WebWS;
  common.isUni() && (JWebSocket = UniWS);
  var JWebSocket$1 = JWebSocket;
  function NetworkWatcher(e) {
    let t = () => {
      let t2 = e.ononline || utils.noop;
      t2();
    }, n = () => {
      "object" == typeof window && window.addEventListener && (window.removeEventListener("online", t), window.addEventListener("online", t));
    };
    return { watch: n };
  }
  function IO(e) {
    function t() {
      let e2 = s({ ignores: [] }), t2 = utils.find(g, (e3) => e3 === T), n2 = g[t2] || {};
      return F(), n2.onmessage = utils.noop, n2.onclose = utils.noop, n2.onerror = utils.noop, S.remove(CONNECT_TOOL.RECONNECT_COUNT), S.remove(CONNECT_TOOL.RECONNECT_FREQUENCY), P(e2, ({ next: e3 }) => {
        e3 = e3 || utils.noop, e3();
      });
    }
    function n() {
      E && j.exec({ msg: { type: NOTIFY_TYPE.MSG }, name: SIGNAL_NAME.S_NTF, $message: e.$message, user: { id: x.id } });
    }
    function s(e2 = {}) {
      let { ignores: t2 = ["token"] } = e2, n2 = utils.clone(x);
      return utils.forEach(t2, (e3) => {
        delete n2[e3];
      }), n2;
    }
    function o() {
      return e.currentDomain = _, e;
    }
    function i(t2) {
      utils.extend(e, t2);
    }
    function r(t2, n2) {
      n2 = n2 || {}, utils.isObject(n2) || (n2 = {}), e.connectHeaders = n2, e.signKey = t2;
    }
    function a(e2, t2) {
      let n2 = { topic: COMMAND_TOPICS.GET_USER_INFO, userId: e2.id };
      B(SIGNAL_CMD.QUERY, n2, (e3) => {
        t2(e3);
      });
    }
    let d = Emitter(), { appkey: c, navList: m, serverList: l = [], isSync: E = true, reconnectCount: u = 100, logger: p } = e;
    utils.isArray(m) || (m = ["https://nav.fake.com"]);
    let g = [], T = {}, y = {}, _ = "", C = utils.noop, S = Cache(), O = Decoder(S, y), f = Encoder(S, y), I = Timer({ timeout: HEART_TIMEOUT }), R = Timer({ timeout: SYNC_MESSAGE_TIME }), A = true, N = CONNECT_STATE.DISCONNECTED, M = [ErrorType.CONNECT_APPKEY_IS_REQUIRE.code, ErrorType.CONNECT_TOKEN_NOT_EXISTS.code, ErrorType.CONNECT_APPKEY_NOT_EXISTS.code, ErrorType.CONNECT_TOKEN_ILLEGAL.code, ErrorType.CONNECT_TOKEN_UNAUTHORIZED.code, ErrorType.CONNECT_TOKEN_EXPIRE.code, ErrorType.CONNECT_APP_BLOCKED.code, ErrorType.CONNECT_USER_BLOCKED.code, ErrorType.CONNECT_USER_KICKED.code, ErrorType.CONNECT_USER_LOGOUT.code], v = (e2) => {
      N = e2.state, d.emit(SIGNAL_NAME.CONN_CHANGED, { ...e2 });
    }, h = () => {
      I.pause(), R.pause();
    }, D = NetworkWatcher({ ononline: () => {
      t();
    } });
    D.watch();
    let U = false, b = (e2 = {}) => {
      let { code: t2 } = e2, n2 = S.getAll();
      if (utils.forEach(n2, (e3, t3) => {
        if (!utils.isNaN(t3)) {
          let { callback: n3 } = e3;
          n3 = n3 || utils.noop, n3(ErrorType.COMMAND_FAILED), S.remove(t3);
        }
      }), !U && !utils.isInclude(M, t2) && !utils.isEqual(N, CONNECT_STATE.DISCONNECTED)) {
        let e3 = s({ ignores: [] });
        return h(), P(e3, ({ next: e4 }) => {
          e4 = e4 || utils.noop, e4();
        });
      }
      if (!utils.isEqual(N, CONNECT_STATE.DISCONNECTED)) {
        let t3 = s();
        v({ state: CONNECT_STATE.DISCONNECTED, ...e2, user: t3 }), h();
      }
    }, x = {}, G = (e2) => {
      utils.extend(x, e2);
    }, k = (e2) => {
      let t2 = common.getNaviStorageKey(c, e2);
      Storage.remove(t2);
    }, q = ({ token: n2, deviceId: s2, _isReconnect: o2 = false }, i2) => {
      async function r2({ servers: o3, userId: r3 }) {
        G({ id: r3, token: n2, deviceId: s2 }), S.set(SIGNAL_NAME.S_CONNECT_ACK, i2);
        let a3 = utils.getRandoms(5).join(""), d2 = Date.now(), m2 = e.signKey || "", E2 = "";
        utils.isEmpty(m2) || (E2 = await common.signatureWithNonce(a3, d2, m2));
        let u2 = { "x-appkey": c, "x-token": n2, "x-platform": "Web", "x-version": VERSION, "x-device": utils.getBrowserVersion(), "x-device_id": s2, "X-Nonce": a3, "X-Timestamp": d2, "X-Signature": E2 }, y2 = e.connectHeaders || {};
        y2 = utils.extend(y2, u2);
        let O2 = { headers: y2 };
        Network.detect(o3, (e2, o4) => {
          if (o4 && utils.isEqual(o4.status, 200)) return C((e3) => {
            e3 = utils.isObject(e3) ? e3 : {};
            let { serverUrls: n3 } = e3;
            n3 = n3 || [], 0 < n3.length && (l = n3.concat(n3), t());
          }), k(r3), P({ token: n2, userId: r3, deviceId: s2 }, i2);
          if (o4 && utils.isEqual(403, o4.status)) return void v({ state: CONNECT_STATE.DISCONNECTED, code: ErrorType.CONNECT_FORBIDDEN });
          _ = e2, e2 = e2.replace(/http:\/\/|https:\/\/|file:\/\/|wss:\/\/|ws:\/\//g, "");
          let { ws: a4 } = utils.getProtocol(_), d3 = `${a4}//${e2}/im`;
          T = new JWebSocket$1(d3), g.push(T), p.info({ tag: LOG_MODULE.WS_CONNECT }), T.onopen = function() {
            let e3 = PLATFORM.WEB;
            common.isDesktop() && (e3 = PLATFORM.DESKTOP);
            let t2 = common.getClientSession();
            B(SIGNAL_CMD.CONNECT, { appkey: c, token: n2, deviceId: s2, platform: e3, clientSession: t2, sdkVersion: VERSION }), g = utils.filter(g, (e4) => 3 != e4.readyState);
          }, T.onclose = (t2) => {
            b({ type: DISCONNECT_TYPE.CLOSE });
          }, T.onerror = () => {
            b({ type: DISCONNECT_TYPE.ERROR });
          }, T.onmessage = function({ data: e3 }) {
            if (common.isUni()) K(e3);
            else {
              let t2 = new FileReader();
              t2.onload = function() {
                K(this.result);
              }, t2.readAsArrayBuffer(e3);
            }
          };
        }, O2);
      }
      utils.isEmpty(S.get(STORAGE.CRYPTO_RANDOM)) && S.set(STORAGE.CRYPTO_RANDOM, utils.getRandoms(8));
      let a2 = o2 ? CONNECT_STATE.RECONNECTING : CONNECT_STATE.CONNECTING;
      return v({ state: a2 }), utils.isEmpty(l) ? Network.getNavis(m, { appkey: c, token: n2, logger: p }, (e2) => {
        let { code: t2, servers: n3, userId: s3 } = e2;
        if (!utils.isEqual(t2, ErrorType.COMMAND_SUCCESS.code)) {
          let e3 = common.getError(t2);
          return k(s3), t2 || (e3 = ErrorType.IM_SERVER_CONNECT_ERROR), v({ state: CONNECT_STATE.DISCONNECTED, code: e3.code }), i2({ error: e3 });
        }
        r2({ servers: n3, userId: s3 });
      }) : r2({ servers: l });
    }, L = 0, P = ({ token: e2, userId: t2, deviceId: n2 }, s2) => {
      clearTimeout(L), p.info({ tag: LOG_MODULE.CON_RECONNECT, userId: t2, deviceId: n2 });
      let o2 = S.get(CONNECT_TOOL.RECONNECT_COUNT), i2 = o2.count || 1, r2 = i2 > u;
      if (r2) return S.remove(CONNECT_TOOL.RECONNECT_COUNT), S.remove(CONNECT_TOOL.RECONNECT_FREQUENCY), v({ state: CONNECT_STATE.DISCONNECTED, code: ErrorType.IM_SERVER_CONNECT_ERROR.code });
      let a2 = S.get(CONNECT_TOOL.RECONNECT_FREQUENCY), c2 = a2.frequency || 1, m2 = 1e3 * c2;
      L = setTimeout(() => {
        i2 += 1, S.set(CONNECT_TOOL.RECONNECT_COUNT, { count: i2 }), c2 *= 2, S.set(CONNECT_TOOL.RECONNECT_FREQUENCY, { frequency: c2 }), q({ token: e2, userId: t2, deviceId: n2, _isReconnect: true }, (e3) => {
          let { error: t3 } = e3;
          utils.isEqual(t3.code, ErrorType.COMMAND_SUCCESS.code) && d.emit(SIGNAL_NAME.CMD_CHATROOM_REJOIN, {}), s2(e3);
        });
      }, m2);
    }, V = [], F = () => {
      T && T.close && T.close(), I.pause(), R.pause(), V.length = 0;
    }, H = () => {
      U = true, N = CONNECT_STATE.DISCONNECTED, F();
    }, B = async (e2, t2, n2) => {
      n2 = n2 || utils.noop;
      let s2 = common.getNum();
      utils.isEqual(e2, SIGNAL_CMD.CONNECT) && (s2 = CONNECT_ACK_INDEX), utils.isEqual(e2, SIGNAL_CMD.PING) && (s2 = PONG_INDEX);
      let o2 = Counter({ cmd: e2 }), i2 = await f.encode(e2, { callback: n2, data: t2, index: s2, counter: o2 });
      if (1 != T.readyState) return F(), n2(ErrorType.COMMAND_FAILED);
      T.send(i2);
      let r2 = utils.clone(t2);
      delete r2.messages, r2.user && (r2.user = { id: r2.user.id }), p.info({ tag: LOG_MODULE.WS_SEND, cmd: e2, ...r2 }), utils.isEqual(SIGNAL_CMD.PUBLISH_ACK, e2) || o2.start(({ cmd: e3 }) => utils.isEqual(e3, SIGNAL_CMD.PING) && 3 > V.length ? V.push({ cmd: e3 }) : void (F(), n2(ErrorType.COMMAND_FAILED)));
    }, j = MessageSyncer(B, d, y, { logger: p }), Y = ChatroomSyncer(B, d, y, { logger: p }), w = ChatroomAttSyncer(B, d, y, { logger: p }), Q = TagSyncer(B, d, y, { logger: p }), K = async (t2) => {
      let { cmd: s2, result: o2, name: i2 } = await O.decode(t2), { index: r2 } = o2, { callback: m2, data: l2, counter: E2, topic: u2 } = S.get(r2);
      if (p.info({ tag: LOG_MODULE.WS_RECEIVE, cmd: s2, code: o2.code, topic: u2 }), E2 && (E2.clear(), V.length = 0), utils.isEqual(i2, SIGNAL_NAME.S_CHATROOM_USER_NTF)) {
        let { chatroomId: e2, time: t3, type: n2, userId: s3 } = o2;
        d.emit(SIGNAL_NAME.CMD_CHATROOM_EVENT, { chatroomId: e2, time: t3, type: n2, userId: s3 });
      }
      if (utils.isEqual(i2, SIGNAL_NAME.S_STREAM_EVENT)) {
        let { conversationType: e2, conversationId: t3, messageId: n2, streams: s3 } = o2, i3 = [], r3 = [];
        if (utils.forEach(s3, (e3) => {
          let { event: t4 } = e3;
          utils.isEqual(t4, STREAM_EVENT.MESSAGE) && i3.push(e3), utils.isEqual(t4, STREAM_EVENT.FINISHED) && r3.push(e3);
        }), !utils.isEqual(i3.length, 0)) {
          let s4 = { conversationType: e2, conversationId: t3, messageId: n2, streams: i3 };
          d.emit(SIGNAL_NAME.CMD_STREAM_APPENDED, s4);
        }
        utils.isEqual(r3.length, 0) || utils.forEach(r3, (s4) => {
          let o3 = { conversationType: e2, conversationId: t3, messageId: n2 };
          d.emit(SIGNAL_NAME.CMD_STREAM_COMPLETED, o3);
        });
      }
      if (utils.isEqual(i2, SIGNAL_NAME.CMD_RECEIVED) && (j.exec({ msg: o2, name: i2, $message: e.$message, user: { id: x.id } }), R.reset()), utils.isEqual(i2, SIGNAL_NAME.S_NTF)) {
        let { type: t3 } = o2, n2 = { msg: o2, name: i2, $message: e.$message, user: { id: x.id } };
        utils.isEqual(t3, NOTIFY_TYPE.MSG) && j.exec(n2), (utils.isEqual(t3, NOTIFY_TYPE.CHATROOM) || utils.isEqual(t3, NOTIFY_TYPE.CHATROOM_DESTORY)) && Y.exec(n2), utils.isEqual(t3, NOTIFY_TYPE.CHATROOM_ATTR) && w.exec(n2), R.reset();
      }
      if (utils.isEqual(s2, SIGNAL_CMD.PUBLISH_ACK)) {
        utils.extend(l2, o2);
        let { conversationType: e2 } = l2;
        utils.isEqual(e2, CONVERATION_TYPE.CHATROOM) || common.updateSyncTime({ ...l2, io: y }), m2(l2);
      }
      if (utils.isEqual(s2, SIGNAL_CMD.QUERY_ACK) && m2 && m2(o2), utils.isEqual(s2, SIGNAL_CMD.CONNECT_ACK)) {
        U = false;
        let t3 = S.get(SIGNAL_NAME.S_CONNECT_ACK) || utils.noop, { ack: { code: s3, userId: i3, timestamp: r3, mentionClearType: d2 } } = o2;
        d2 = d2 || 0;
        let m3 = CONNECT_STATE.CONNECT_FAILED, l3 = common.getError(s3);
        if (utils.isEqual(s3, ErrorType.CONNECT_SUCCESS.code)) return A && !e.isPC && (common.updateSyncTime({ sentTime: r3, isSender: true, io: y }), common.updateSyncTime({ sentTime: r3, isSender: false, io: y })), A = false, m3 = CONNECT_STATE.CONNECTED, G({ id: i3 }), Storage.setPrefix(`${c}_${i3}`), S.remove(CONNECT_TOOL.RECONNECT_FREQUENCY), a({ id: i3 }, ({ user: s4 }) => {
          s4 = s4 || {};
          let o3 = s4.nickname, r4 = s4.userPortrait, a2 = utils.toObject(s4.extFields);
          if (G({ name: o3, portrait: r4, exts: a2, updatedTime: s4.updatedTime, mentionClearType: d2 }), t3({ user: x, error: l3, next: () => {
            v({ state: m3, user: x });
          } }), e.isPC) {
            let t4 = () => {
              j.exec({ time: Storage.get(STORAGE.SYNC_CONVERSATION_TIME).time || 0, name: SIGNAL_NAME.S_SYNC_CONVERSATION_NTF, user: { id: x.id }, $conversation: e.$conversation }), n(), Q.exec({ $conversation: e.$conversation });
            }, s5 = Storage.get(STORAGE.SYNC_CONVERSATION_TIME).time || 0;
            utils.isEqual(s5, 0) ? e.$socket.openDB({ appkey: c, userId: i3, token: x.token }).then(() => {
              t4();
            }) : t4();
          } else n();
          I.resume(() => {
            B(SIGNAL_CMD.PING, {}), p.info({ tag: LOG_MODULE.HB_START });
          }), R.resume(() => {
            j.exec({ msg: { type: NOTIFY_TYPE.MSG }, name: SIGNAL_NAME.S_NTF, $message: e.$message, user: { id: x.id } });
          });
        });
        utils.isEqual(s3, ErrorType.CONNECT_SECURITY_DOMAIN_ERROR.code) && (U = true), v({ state: m3, user: x, code: s3 }), t3({ user: x, error: l3 });
      }
      if (utils.isEqual(s2, SIGNAL_CMD.DISCONNECT)) {
        let { code: e2, extra: t3 } = o2;
        b({ code: e2, extra: t3, type: DISCONNECT_TYPE.SERVER });
      }
      if (utils.isEqual(i2, SIGNAL_NAME.S_PONG) && p.info({ tag: LOG_MODULE.HB_STOP }), utils.isEqual(i2, SIGNAL_NAME.S_RTC_INVITE_NTF) && d.emit(SIGNAL_NAME.CMD_RTC_INVITE_EVENT, o2), utils.isEqual(i2, SIGNAL_NAME.S_RTC_ROOM_EVENT)) {
        let { roomEventType: e2, room: t3, members: n2, reason: s3 } = o2;
        d.emit(SIGNAL_NAME.CMD_RTC_ROOM_EVENT, { roomEventType: e2, room: t3, members: n2, reason: s3 });
      }
      S.remove(r2);
    }, J = () => utils.isEqual(N, CONNECT_STATE.CONNECTED), W = () => utils.isEqual(N, CONNECT_STATE.DISCONNECTED);
    return utils.extend(y, { getConfig: o, setConfig: i, setConnectParams: r, connect: q, disconnect: H, sendCommand: B, isConnected: J, isNeedConnect: W, getCurrentUser: s, setServerUrlProider: (e2) => {
      C = e2;
    }, getVersion: () => VERSION, sync: (e2) => {
      e2 = utils.isArray(e2) ? e2 : [e2];
      let t2 = o();
      utils.forEach(e2, (e3) => {
        let n2 = { ...e3, $message: t2.$message }, { msg: { type: s2 } } = e3;
        utils.isEqual(s2, NOTIFY_TYPE.CHATROOM) && Y.exec(n2), utils.isEqual(s2, NOTIFY_TYPE.CHATROOM_ATTR) && w.exec(n2);
      });
    }, ...d }), y;
  }
  var isGroup = (e) => utils.isEqual(CONVERATION_TYPE.GROUP, e);
  var formatMsg = ({ message: e, senders: t, groups: n }) => {
    let { content: p = "{}", senderId: s, conversationType: o, conversationId: i, mentionInfo: l = "{}", isRead: r, isStream: a, streams: d, isSender: c, isUpdated: m, referMsg: E = "{}", mergeMsg: u = "{}", reactions: g = "{}", attribute: T = "" } = e;
    p = utils.parse(p), l = utils.parse(l);
    let y = utils.filter(t, (e2) => utils.isEqual(e2.id, s))[0] || {}, _ = {};
    return _ = isGroup(o) ? utils.filter(n, (e2) => utils.isEqual(e2.id, i))[0] || {} : utils.filter(t, (e2) => utils.isEqual(e2.id, i))[0] || {}, d || (d = "[]"), d = utils.parse(d), e = utils.extend(e, { mergeMsg: utils.parse(u), referMsg: utils.parse(E), reactions: utils.parse(g), conversationTitle: _.name, conversationPortrait: _.portrait, conversationExts: _.exts, content: p, sender: y, mentionInfo: l, streams: d, isStream: !!a, sentTime: +e.sentTime, isRead: !!r, isSender: !!c, isUpdated: !!m, attribute: T }), e;
  };
  var formatMsgs = ({ messages: e, senders: t, groups: n }) => {
    let s = utils.map(e, (e2) => {
      let s2 = formatMsg({ message: e2, senders: t, groups: n });
      return s2;
    });
    return s;
  };
  var formatConversation = ({ conversation: e, users: t, groups: n, friends: s }) => {
    if (utils.isEmpty(e)) return e;
    s = s || [];
    let { id: o, type: i, draft: r, unreadCount: a, isTop: d, undisturbType: c, sortTime: m, mentions: p, latestMessageTid: l, latestMessageId: E, latestMessageName: u, latestMessageIsSender: g, latestMessageIsUpdated: T, latestMessageSentTime: y, latestMessageSenderId: _, latestMessageContent: C, latestMessageMessageIndex: S, latestMessageIsRead: O, latestMessageIsMass: f, latestUnreadCount: I, latestReadCount: R, latestReadIndex: A, latestUnreadIndex: N, latestMentionInfo: M, unreadTag: v } = e;
    p = p || "{}";
    let h = utils.filter(t, (e2) => utils.isEqual(e2.id, _))[0] || { id: _ }, D = { name: "", portrait: "", exts: {} };
    D = isGroup(i) ? utils.filter(n, (e2) => utils.isEqual(e2.id, o))[0] || D : utils.filter(t, (e2) => utils.isEqual(e2.id, o))[0] || D;
    let U = D.name;
    if (!isGroup(i)) {
      let e2 = utils.filter(s, (e3) => utils.isEqual(e3.id, o))[0] || { display_name: D.name };
      U = e2.display_name;
    }
    a = 0 < a ? a : 0;
    let b = { conversationId: o, conversationType: i, conversationPortrait: D.portrait, conversationTitle: D.name, conversationExts: D.exts, conversationAlias: U, draft: r || "", isTop: !!d, undisturbType: c, latestReadIndex: +A, latestUnreadIndex: +N, latestMessage: { conversationId: o, conversationType: i, conversationPortrait: D.portrait, conversationTitle: D.name, conversationExts: D.exts, content: utils.parse(C), isRead: !!O, isSender: !!g, isUpdated: !!T, isMass: !!f, messageId: E, tid: l, mentionInfo: utils.parse(M), messageIndex: S, name: u, readCount: +(R || 0), unreadCount: +(I || 0), sentTime: +y, referMsg: {}, sender: h }, sortTime: +m || 0, unreadCount: a || 0, mentions: utils.parse(p), unreadTag: v || UNREAD_TAG.READ };
    return utils.isEmpty(E) && (b.latestMessage = {}), b;
  };
  var formatConversations = ({ conversations: e, users: t, groups: n, friends: s }) => {
    let o = utils.map(e, (e2) => {
      let o2 = formatConversation({ conversation: e2, users: t, groups: n, friends: s });
      return o2;
    });
    return o;
  };
  var createMentions = (e, t, n) => {
    let { mentionInfo: s } = t, { senders: o = [], msgs: i = [] } = e;
    if (utils.isEqual(t.name, MESSAGE_TYPE.RECALL_INFO)) {
      let { content: { messageId: n2 }, sender: e2 } = t, s2 = utils.find(i, (e3) => utils.isEqual(e3.messageId, n2));
      -1 < s2 && i.splice(s2, 1);
      let r2 = -1 < utils.find(i, (t2) => utils.isEqual(t2.senderId, e2.id));
      if (!r2) {
        let e3 = utils.find(o, (e4) => utils.isEqual(t.sender.id, e4.id));
        utils.isEqual(e3, -1) || o.splice(e3, 1);
      }
      let a2 = i.length;
      return { isMentioned: 0 < a2, senders: o, msgs: i, count: a2 };
    }
    if (utils.isEqual(t.name, MESSAGE_TYPE.CLIENT_REMOVE_MSGS)) {
      let { content: { messages: n2 }, sender: e2 } = t, s2 = {};
      utils.forEach(n2, ({ messageId: e3 }) => {
        let t2 = utils.find(i, (t3) => {
          let n3 = utils.isEqual(t3.messageId, e3);
          return n3 && (s2[t3.senderId] = t3.senderId), n3;
        });
        -1 < t2 && i.splice(t2, 1);
      }), utils.forEach(s2, (e3) => {
        let t2 = -1 < utils.find(i, (t3) => utils.isEqual(t3.senderId, e3));
        if (!t2) {
          let t3 = utils.find(o, (t4) => utils.isEqual(e3, t4.id));
          utils.isEqual(t3, -1) || o.splice(t3, 1);
        }
      });
      let r2 = i.length;
      return { isMentioned: 0 < r2, senders: o, msgs: i, count: r2 };
    }
    if (utils.isEmpty(s)) return e;
    let { members: r, mentionType: a } = s, d = utils.find(r, (e2) => utils.isEqual(n.id, e2.id));
    if (-1 < d || utils.isEqual(a, MENTION_TYPE.ALL)) {
      i.push({ senderId: t.sender.id, messageId: t.messageId, sentTime: t.sentTime, mentionType: a });
      let e2 = utils.find(o, (e3) => utils.isEqual(t.sender.id, e3.id));
      utils.isEqual(e2, -1) && o.push(t.sender);
    }
    let c = i.length;
    return { isMentioned: 0 < c, senders: o, msgs: i, count: c };
  };
  function isNestInclude(e, t, n) {
    let s = false;
    for (var o = 0; o < e.length; o++) for (var r = 0; r < t.length && (s = n(e[o], t[r]), !s); r++) ;
    return s;
  }
  function hasUncompletedStream(e) {
    let t = false;
    for (var n = 0; n < e.length; n++) {
      let s = e[n], { isStream: o, streams: i } = s;
      if (o = !!o, i || (i = "[]"), i = utils.parse(i), o && utils.isEqual(i.length, 0)) {
        t = true;
        break;
      }
    }
    return t;
  }
  var tools = { isGroup, formatMsg, formatMsgs, formatConversations, formatConversation, createMentions, isNestInclude, hasUncompletedStream };
  function Conversation$1(e, t) {
    function n(t2) {
      let { conversationId: n2, conversationType: o2, conversationTitle: i2, conversationPortrait: r2, conversationExts: a2, mentionInfo: d2, messageId: c2 } = t2, m2 = { conversationId: n2, conversationType: o2, conversationTitle: i2, conversationPortrait: r2, conversationExts: a2, latestMessage: t2, unreadCount: 0, updatedTime: 0, undisturbType: t2.undisturbType }, p2 = s.getPer(t2), l2 = p2.mentions || {}, E2 = e.getCurrentUser();
      if (l2 = tools.createMentions(l2, t2, E2), t2.isSender) {
        let e2 = s.getPer(t2);
        utils.extend(m2, { conversationTitle: e2.conversationTitle, conversationPortrait: e2.conversationPortrait, conversationExts: e2.conversationExts });
      }
      return utils.extend(m2, { mentions: l2 }), m2;
    }
    let s = common.ConversationUtils();
    e.on(SIGNAL_NAME.CMD_CONVERSATION_CHANGED, (o2) => {
      function i2(e2) {
        let o3 = n(e2);
        if (s.isExisted(o3)) {
          s.update(o3);
          let e3 = s.getPer(o3);
          return t.emit(EVENT.CONVERSATION_CHANGED, { conversations: utils.clone([e3]) });
        }
        s.update([o3]);
        let i3 = s.getPer(o3);
        t.emit(EVENT.CONVERSATION_ADDED, { conversations: utils.clone([i3]) });
      }
      if (!utils.isEqual(o2.name, MESSAGE_TYPE.COMMAND_MSG_EXSET)) {
        if (utils.isEqual(o2.name, MESSAGE_TYPE.COMMAND_DELETE_MSGS)) return e.emit(SIGNAL_NAME.CMD_CONVERSATION_CHANGED, { ...o2, name: MESSAGE_TYPE.CLIENT_REMOVE_MSGS });
        if (utils.isEqual(o2.name, MESSAGE_TYPE.COMMAND_ADD_CONVERSATION_TO_TAG)) {
          let { content: { id: e2, name: n2, conversations: s2 } } = o2;
          return t.emit(EVENT.TAG_CONVERSATION_ADDED, { id: e2, conversations: s2 });
        }
        if (utils.isEqual(o2.name, MESSAGE_TYPE.COMMAND_CONVERSATION_TAG_REMOVE)) {
          let { content: { tags: e2 } } = o2;
          return t.emit(EVENT.TAG_REMOVED, { tags: e2 });
        }
        if (utils.isEqual(o2.name, MESSAGE_TYPE.COMMAND_CONVERSATION_TAG_CREATE)) {
          let { content: { tags: e2 } } = o2, n2 = [], s2 = [];
          if (utils.forEach(e2, (e3) => {
            let t2 = { id: e3.tag, name: e3.tag_name || "", conversations: e3.conversations || [], order: e3.tag_order || 0 };
            e3.is_add ? n2.push(t2) : s2.push(t2);
          }), !utils.isEmpty(n2)) return t.emit(EVENT.TAG_CREATED, { tags: n2 });
          if (!utils.isEmpty(s2)) return t.emit(EVENT.TAG_CHANGED, { tags: s2 });
        }
        if (utils.isEqual(o2.name, MESSAGE_TYPE.COMMAND_REMOVE_CONVERS_FROM_TAG)) {
          let { content: { id: e2, conversations: n2 } } = o2;
          return t.emit(EVENT.TAG_CONVERSATION_REMOVED, { id: e2, conversations: n2 });
        }
        if (utils.isEqual(o2.name, MESSAGE_TYPE.COMMAND_ADD_CONVER)) {
          let { content: e2 } = o2;
          s.update(e2);
          let n2 = s.getPer(e2);
          return t.emit(EVENT.CONVERSATION_ADDED, { conversations: utils.clone([n2]) });
        }
        if (utils.isEqual(o2.name, MESSAGE_TYPE.COMMAND_CLEAR_TOTALUNREAD)) {
          let { content: { clearTime: n2 } } = o2, i3 = s.get(), r2 = e.getCurrentUser();
          return s.read(i3, r2.mentionClearType), t.emit(EVENT.CLEAR_TOTAL_UNREADCOUNT, { clearTime: n2 });
        }
        if (utils.isEqual(o2.name, MESSAGE_TYPE.COMMAND_REMOVE_CONVERS)) {
          let { content: { conversations: e2 } } = o2, n2 = [];
          return utils.forEach(e2, (e3) => {
            let t2 = s.remove(e3);
            n2.push(t2);
          }), t.emit(EVENT.CONVERSATION_REMOVED, { conversations: n2 });
        }
        if (utils.isEqual(o2.name, MESSAGE_TYPE.COMMAND_TOPCONVERS)) {
          let { content: { conversations: e2 } } = o2, n2 = e2[0] || { isTop: false }, i3 = s.modify(e2, { isTop: n2.isTop });
          return t.emit(EVENT.CONVERSATION_TOP, { conversations: e2 }), t.emit(EVENT.CONVERSATION_CHANGED, { conversations: i3 });
        }
        if (utils.isEqual(o2.name, MESSAGE_TYPE.COMMAND_UNDISTURB)) {
          let { content: { conversations: e2 } } = o2, n2 = e2[0] || { undisturbType: UNDISTURB_TYPE.UNDISTURB }, i3 = s.modify(e2, { undisturbType: n2.undisturbType });
          return t.emit(EVENT.CONVERSATION_UNDISTURBED, { conversations: e2 }), t.emit(EVENT.CONVERSATION_CHANGED, { conversations: i3 });
        }
        if (utils.isEqual(o2.name, MESSAGE_TYPE.CLEAR_MSG)) {
          let { content: { cleanTime: e2, conversationType: n2, conversationId: i3, senderId: r2 } } = o2, a2 = { conversationType: n2, conversationId: i3 }, d2 = s.getPer(a2) || a2, { latestMessage: c2 } = d2 || {};
          if (c2 = c2 || { sender: { id: "" } }, e2 >= c2.sentTime) {
            if (!utils.isEmpty(r2) && !utils.isEqual(r2, c2.sender.id)) return;
            d2.latestMessage = {}, t.emit(EVENT.CONVERSATION_CHANGED, { conversations: [d2] });
          }
          return;
        }
        if (utils.isEqual(MESSAGE_TYPE.CLIENT_REMOVE_MSGS, o2.name)) {
          let { content: { messages: n2 } } = o2;
          if (utils.isEmpty(n2)) return;
          let i3 = n2[0], r2 = s.getPer(i3);
          utils.isEmpty(r2) && (r2 = { latestMessage: { tid: "" } });
          let a2 = utils.map(n2, (e2) => e2.tid), { latestMessage: d2 } = r2, c2 = r2.mentions || {}, m2 = c2.msgs || [], p2 = tools.isNestInclude(m2, n2, (e2, t2) => utils.isEqual(e2.messageId, t2.tid)), l2 = utils.isInclude(a2, d2.tid);
          if (l2 || p2) {
            let n3 = s.getPer(o2), i4 = n3.mentions || {}, r3 = e.getCurrentUser();
            i4 = tools.createMentions(i4, o2, r3);
            let a3 = { mentions: i4 };
            l2 && utils.extend(a3, { latestMessage: {} });
            let d3 = s.modify(n3, a3);
            t.emit(EVENT.CONVERSATION_CHANGED, { conversations: utils.clone(d3) });
          }
          return;
        }
        if (utils.isEqual(o2.name, MESSAGE_TYPE.RECALL)) {
          let { content: { messageId: e2 } } = o2, t2 = s.getPer(o2), { latestMessage: n2, mentions: i3 } = t2 || {};
          n2 = n2 || {};
          let r2 = utils.isEqual(n2.messageId, e2);
          i3 = i3 || {};
          let a2 = i3.msgs || [], d2 = utils.find(a2, (t3) => utils.isEqual(t3.messageId, e2));
          if (!r2 && utils.isEqual(d2, -1)) return;
          o2 = utils.extend(o2, { name: MESSAGE_TYPE.RECALL_INFO });
        }
        if (!utils.isInclude([MESSAGE_TYPE.READ_MSG, MESSAGE_TYPE.READ_GROUP_MSG], o2.name)) {
          if (utils.isEqual(o2.name, MESSAGE_TYPE.CLEAR_UNREAD)) {
            let { content: n3 } = o2, { conversations: i3 } = n3, r2 = e.getCurrentUser(), a2 = s.read(i3, r2.mentionClearType);
            return t.emit(EVENT.CONVERSATION_CLEARUNREAD, { conversations: i3 }), void (utils.isEmpty(a2) || t.emit(EVENT.CONVERSATION_CHANGED, { conversations: a2 }));
          }
          if (utils.isEqual(o2.name, MESSAGE_TYPE.COMMAND_MARK_UNREAD)) {
            let { content: { conversations: e2 } } = o2, n3 = s.modify(e2);
            return t.emit(EVENT.CONVERSATION_CHANGED, { conversations: n3 });
          }
          if (utils.isEqual(o2.name, MESSAGE_TYPE.MODIFY)) {
            let e2 = s.getPer(o2), { latestMessage: t2 } = e2 || {};
            if (t2 = t2 || {}, !utils.isEqual(t2.messageId, o2.messageId)) return;
            utils.extend(o2, { name: t2.name, isUpdated: true });
          }
          let n2 = common.formatter.toMsg(o2.flags) || {};
          n2.isStorage && i2(o2);
        }
      }
    }), e.on(SIGNAL_NAME.CLIENT_CLEAR_MEMORY_CACHE, () => {
      s.clear();
    });
    let o = (t2) => {
      let n2 = e.getConfig();
      n2.isPC || e.emit(SIGNAL_NAME.CMD_CONVERSATION_CHANGED, t2);
    }, i = (t2 = {}) => utils.deferred((n2, o2) => {
      let i2 = common.check(e, t2, []);
      if (!utils.isEmpty(i2)) return o2(i2);
      let { count: a2 = 50, time: d2 = 0, conversationType: r2, order: c2 = CONVERSATION_ORDER.FORWARD } = t2;
      c2 = utils.isEqual(c2, CONVERSATION_ORDER.FORWARD) ? CONVERSATION_ORDER.FORWARD : CONVERSATION_ORDER.BACKWARD;
      let m2 = e.getCurrentUser(), p2 = { topic: COMMAND_TOPICS.CONVERSATIONS, time: 0, count: a2, order: c2, userId: m2.id, conversationType: r2 };
      utils.extend(p2, t2), e.sendCommand(SIGNAL_CMD.QUERY, p2, (e2) => {
        let { code: t3, msg: i3 } = e2;
        if (!utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3)) return o2({ code: t3, msg: i3 });
        if (!utils.isUndefined(r2)) {
          let t4 = utils.map(e2.conversations, (e3) => {
            let { unreadCount: t5 } = e3;
            return e3.unreadCount = 0 > t5 ? 0 : t5, e3;
          });
          return n2(utils.clone({ conversations: t4.reverse(), isFinished: e2.isFinished }));
        }
        let { conversations: a3 } = e2;
        s.setSynced(), s.add(a3), n2({ conversations: utils.clone(a3), isFinished: e2.isFinished });
      });
    }), r = (t2 = {}) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, []);
      if (!utils.isEmpty(o2)) return s2(o2);
      let { count: r2 = 50, time: a2 = 0, conversationType: i2, order: d2 = CONVERSATION_ORDER.FORWARD } = t2;
      d2 = utils.isEqual(d2, CONVERSATION_ORDER.FORWARD) ? CONVERSATION_ORDER.FORWARD : CONVERSATION_ORDER.BACKWARD;
      let c2 = e.getCurrentUser(), m2 = { topic: COMMAND_TOPICS.PUBLIC_CONVERSATIONS, time: 0, count: r2, order: d2, userId: c2.id, conversationType: i2 };
      utils.extend(m2, t2), e.sendCommand(SIGNAL_CMD.QUERY, m2, (e2) => {
        let { code: t3, msg: o3 } = e2;
        if (!utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3)) return s2({ code: t3, msg: o3 });
        let { conversations: i3, isFinished: r3 } = e2;
        n2({ conversations: utils.clone(i3), isFinished: r3 });
      });
    }), a = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.REMOVECONVERSATION);
      if (!utils.isEmpty(o2)) return s2(o2);
      let i2 = e.getCurrentUser(), r2 = { topic: COMMAND_TOPICS.REMOVE_CONVERSATION, conversations: t2, userId: i2.id };
      e.sendCommand(SIGNAL_CMD.QUERY, r2, (s3) => {
        let o3 = utils.isArray(t2) ? t2 : [t2], i3 = e.getConfig(), { timestamp: r3, code: a2 } = s3;
        if (o3 = utils.map(o3, (e2) => (e2.time = r3, e2)), utils.isEqual(ErrorType.COMMAND_SUCCESS.code, a2) && common.updateSyncTime({ isSender: true, sentTime: r3, io: e }), !i3.isPC) {
          let t3 = { name: MESSAGE_TYPE.COMMAND_REMOVE_CONVERS, content: { conversations: o3 } };
          e.emit(SIGNAL_NAME.CMD_CONVERSATION_CHANGED, t3);
        }
        n2();
      });
    }), d = (t2) => utils.deferred((o2, i2) => {
      let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.INSERTCONVERSATION);
      if (!utils.isEmpty(r2)) return i2(r2);
      let a2 = e.getCurrentUser(), d2 = { topic: COMMAND_TOPICS.INSERT_CONVERSATION, conversation: t2, userId: a2.id };
      e.sendCommand(SIGNAL_CMD.QUERY, d2, ({ code: r3, msg: a3, timestamp: d3 }) => {
        if (r3) return i2({ code: r3, msg: a3 });
        common.updateSyncTime({ isSender: true, sentTime: d3, io: e });
        let c2 = n({ ...t2, sentTime: Date.now() });
        s.update(c2);
        let m2 = s.getPer(c2);
        o2({ conversation: m2 });
      });
    }), c = (t2) => utils.deferred((n2, o2) => {
      let i2 = common.check(e, t2, FUNC_PARAM_CHECKER.GET_CONVERSATION);
      if (!utils.isEmpty(i2)) return o2(i2);
      let r2 = e.getCurrentUser(), a2 = { topic: COMMAND_TOPICS.GET_CONVERSATION, conversation: t2, userId: r2.id };
      e.sendCommand(SIGNAL_CMD.QUERY, a2, ({ code: e2, msg: t3, conversation: i3 }) => e2 ? o2({ code: e2, msg: t3 }) : void (!utils.isEmpty(i3) && s.update(i3), n2({ conversation: i3 })));
    }), m = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.MUTE_CONVERSATION);
      if (!utils.isEmpty(o2)) return s2(o2);
      let i2 = e.getCurrentUser(), r2 = { topic: COMMAND_TOPICS.MUTE_CONVERSATION, conversations: t2, userId: i2.id };
      e.sendCommand(SIGNAL_CMD.QUERY, r2, ({ code: o3, msg: i3, timestamp: r3 }) => {
        if (!utils.isEqual(ErrorType.COMMAND_SUCCESS.code, o3)) return s2({ code: o3, msg: i3 });
        common.updateSyncTime({ isSender: true, sentTime: r3, io: e });
        let a2 = e.getConfig();
        if (!a2.isPC) {
          let n3 = utils.isArray(t2) ? t2 : [t2], s3 = { name: MESSAGE_TYPE.COMMAND_UNDISTURB, content: { conversations: n3 } };
          e.emit(SIGNAL_NAME.CMD_CONVERSATION_CHANGED, s3);
        }
        n2();
      });
    }), p = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.SET_TOP_CONVERSATION);
      if (!utils.isEmpty(o2)) return s2(o2);
      let i2 = e.getCurrentUser();
      t2 = utils.isArray(t2) ? t2 : [t2];
      let r2 = { topic: COMMAND_TOPICS.TOP_CONVERSATION, conversations: t2, userId: i2.id };
      e.sendCommand(SIGNAL_CMD.QUERY, r2, ({ code: o3, msg: i3, timestamp: r3 }) => {
        if (!utils.isEqual(ErrorType.COMMAND_SUCCESS.code, o3)) return s2({ code: o3, msg: i3 });
        common.updateSyncTime({ isSender: true, sentTime: r3, io: e });
        let a2 = e.getConfig();
        if (!a2.isPC) {
          let n3 = { name: MESSAGE_TYPE.COMMAND_TOPCONVERS, content: { conversations: t2 } };
          e.emit(SIGNAL_NAME.CMD_CONVERSATION_CHANGED, n3);
        }
        n2();
      });
    }), l = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, []);
      if (!utils.isEmpty(o2)) return s2(o2);
      t2 = t2 || {};
      let { count: i2 = 50, time: r2 = 0 } = t2, a2 = e.getCurrentUser(), d2 = { topic: COMMAND_TOPICS.QUERY_TOP_CONVERSATIONS, time: 0, count: i2, userId: a2.id };
      utils.extend(d2, t2), e.sendCommand(SIGNAL_CMD.QUERY, d2, (e2) => {
        let { code: t3, msg: o3 } = e2;
        return utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3) ? void n2({ conversations: e2.conversations, isFinished: e2.isFinished }) : s2({ code: t3, msg: o3 });
      });
    }), E = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.CLEARUNREADCOUNT);
      if (!utils.isEmpty(o2)) return s2(o2);
      let i2 = e.getCurrentUser(), r2 = { topic: COMMAND_TOPICS.CLEAR_UNREAD };
      utils.extend(r2, { conversations: t2, userId: i2.id }), e.sendCommand(SIGNAL_CMD.QUERY, r2, (s3) => {
        let { timestamp: o3, code: i3 } = s3;
        utils.isEqual(ErrorType.COMMAND_SUCCESS.code, i3) && common.updateSyncTime({ isSender: true, sentTime: o3, io: e });
        let r3 = e.getConfig();
        if (!r3.isPC) {
          let n3 = { name: MESSAGE_TYPE.CLEAR_UNREAD, content: { conversations: t2 } };
          e.emit(SIGNAL_NAME.CMD_CONVERSATION_CHANGED, n3);
        }
        n2();
      });
    }), u = (t2 = {}) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, {}, {});
      if (!utils.isEmpty(o2)) return s2(o2);
      let { conversationTypes: a2 = [], ignoreConversations: i2, tag: r2 } = t2;
      if (a2 = utils.isArray(a2) ? a2 : [a2], !utils.isEmpty(i2)) {
        let n3 = common.check(e, t2, FUNC_PARAM_CHECKER.GET_TOTAL_UNREADCOUNT);
        if (!utils.isEmpty(n3)) return s2(n3);
      }
      let { id: d2 } = e.getCurrentUser(), c2 = { topic: COMMAND_TOPICS.GET_UNREAD_TOTLAL_CONVERSATION, userId: d2, conversationTypes: a2, ignoreConversations: i2, tag: r2 };
      e.sendCommand(SIGNAL_CMD.QUERY, c2, ({ count: e2 }) => {
        e2 = e2 || 0, n2({ count: e2 });
      });
    }), g = () => utils.deferred((t2, n2) => {
      let o2 = common.check(e, {}, {});
      if (!utils.isEmpty(o2)) return n2(o2);
      let { id: i2 } = e.getCurrentUser(), r2 = { topic: COMMAND_TOPICS.CLEAR_UNREAD_TOTLAL_CONVERSATION, userId: i2 };
      e.sendCommand(SIGNAL_CMD.QUERY, r2, () => {
        let n3 = s.get(), o3 = e.getCurrentUser();
        s.read(n3, o3.mentionClearType), t2();
      });
    }), T = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.SET_DRAFT);
      if (!utils.isEmpty(o2)) return s2(o2);
      let i2 = common.getDraftKey(t2), { draft: r2 } = t2;
      Storage.set(i2, r2), n2();
    }), y = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.GET_DRAFT);
      if (!utils.isEmpty(o2)) return s2(o2);
      let i2 = common.getDraftKey(t2), r2 = Storage.get(i2);
      n2(r2);
    }), _ = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.GET_DRAFT);
      if (!utils.isEmpty(o2)) return s2(o2);
      let i2 = common.getDraftKey(t2), r2 = Storage.remove(i2);
      n2(r2);
    }), C = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.SET_ALL_DISTURB);
      if (!utils.isEmpty(o2)) return s2(o2);
      let { code: i2 } = ErrorType.ILLEGAL_TYPE_PARAMS, r2 = { timezone: "", times: [] }, { type: a2, timezone: d2, times: c2 } = t2, m2 = utils.isEqual(a2, UNDISTURB_TYPE.DISTURB);
      if (m2 && !utils.isString(d2)) {
        let e2 = "timezone \u53C2\u6570\u4E0D\u5408\u6CD5\uFF0C\u8BF7\u68C0\u67E5\uFF0C\u683C\u5F0F\u793A\u4F8B\uFF1AAsia/Shanghai";
        return s2({ msg: "timezone \u53C2\u6570\u4E0D\u5408\u6CD5\uFF0C\u8BF7\u68C0\u67E5\uFF0C\u683C\u5F0F\u793A\u4F8B\uFF1AAsia/Shanghai", code: i2 });
      }
      if (m2 && !utils.isArray(c2)) {
        let e2 = "times \u53C2\u6570\u4E0D\u5408\u6CD5\uFF0C\u8BF7\u68C0\u67E5\uFF0C\u683C\u5F0F\u793A\u4F8B\uFF1A[{ start: '12:00', end: '13:00' }]";
        return s2({ msg: "times \u53C2\u6570\u4E0D\u5408\u6CD5\uFF0C\u8BF7\u68C0\u67E5\uFF0C\u683C\u5F0F\u793A\u4F8B\uFF1A[{ start: '12:00', end: '13:00' }]", code: i2 });
      }
      let p2 = true, l2 = 0;
      c2 = c2 || [];
      for (let e2 = 0, t3; e2 < c2.length; e2++) {
        if (t3 = c2[e2], !utils.isObject(t3)) {
          p2 = false, l2 = e2;
          break;
        }
        let { start: n3, end: s3 } = t3;
        if (!utils.isValidHMTime(n3) || !utils.isValidHMTime(s3)) {
          p2 = false, l2 = e2;
          break;
        }
      }
      if (!p2) {
        let e2 = `times \u4E0B\u6807 ${l2} \u53C2\u6570\uFF0C\u65F6\u95F4\u683C\u5F0F\u4E0D\u6B63\u786E`;
        return s2({ msg: e2, code: i2 });
      }
      r2 = utils.extend(r2, t2);
      let { id: E2 } = e.getCurrentUser(), u2 = { topic: COMMAND_TOPICS.SET_ALL_DISTURB, userId: E2, ...r2 };
      e.sendCommand(SIGNAL_CMD.QUERY, u2, () => {
        n2();
      });
    }), S = () => utils.deferred((t2, n2) => {
      let s2 = common.check(e, {}, {});
      if (!utils.isEmpty(s2)) return n2(s2);
      let { id: o2 } = e.getCurrentUser(), i2 = { topic: COMMAND_TOPICS.GET_ALL_DISTURB, userId: o2 };
      e.sendCommand(SIGNAL_CMD.QUERY, i2, (e2) => {
        let { timezone: s3, times: o3, type: i3, code: r2 } = e2;
        return utils.isEqual(ErrorType.COMMAND_SUCCESS.code, r2) ? void t2({ timezone: s3, times: o3, type: i3 }) : n2({ code: r2, msg: "" });
      });
    }), O = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.MARK_UNREAD);
      if (!utils.isEmpty(o2)) return s2(o2);
      t2 = utils.clone(t2);
      let { id: i2 } = e.getCurrentUser(), r2 = utils.isArray(t2) ? t2 : [t2], a2 = { topic: COMMAND_TOPICS.MARK_CONVERSATION_UNREAD, userId: i2, conversations: r2 };
      e.sendCommand(SIGNAL_CMD.QUERY, a2, (t3) => {
        let { timestamp: o3, code: i3 } = t3;
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, i3)) {
          common.updateSyncTime({ isSender: true, sentTime: o3, io: e });
          let t4 = e.getConfig();
          if (!t4.isPC) {
            let t5 = { name: MESSAGE_TYPE.COMMAND_MARK_UNREAD, content: { conversations: r2 } };
            e.emit(SIGNAL_NAME.CMD_CONVERSATION_CHANGED, t5);
          }
          n2();
        } else {
          let e2 = common.getError(i3);
          s2(e2);
        }
      });
    }), f = (t2) => utils.deferred((n2, s2) => {
      let i2 = common.check(e, t2, FUNC_PARAM_CHECKER.CREATE_CONVERSATION_TAG);
      if (!utils.isEmpty(i2)) return s2(i2);
      let r2 = utils.clone(t2), a2 = utils.isArray(r2) ? r2 : [r2], { id: d2 } = e.getCurrentUser(), c2 = { topic: COMMAND_TOPICS.TAG_CREATE, userId: d2, tag: a2 };
      e.sendCommand(SIGNAL_CMD.QUERY, c2, (t3) => {
        let { timestamp: i3, code: r3, tags: d3 } = t3;
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, r3)) {
          common.updateSyncTime({ isSender: true, sentTime: i3, io: e });
          let s3 = [];
          utils.forEach(a2, (e2) => {
            let t4 = utils.find(d3, (t5) => utils.isEqual(e2.id, t5.tag)), n3 = false;
            -1 < t4 && (n3 = d3[t4].isAdd), s3.push({ tag: e2.id, tag_name: e2.name, conversations: [], tag_order: e2.order || 0, is_add: n3 });
          });
          let r4 = { name: MESSAGE_TYPE.COMMAND_CONVERSATION_TAG_CREATE, content: { tags: s3 } };
          o(r4), n2(t3);
        } else {
          let e2 = common.getError(r3);
          s2(e2);
        }
      });
    }), I = (t2) => utils.deferred((n2, s2) => {
      let i2 = common.check(e, t2, FUNC_PARAM_CHECKER.REMOVE_CONVERSATION_TAG);
      if (!utils.isEmpty(i2)) return s2(i2);
      let r2 = utils.clone(t2), { id: a2 } = e.getCurrentUser(), d2 = { topic: COMMAND_TOPICS.TAG_REMOVE, userId: a2, tag: r2 };
      e.sendCommand(SIGNAL_CMD.QUERY, d2, (i3) => {
        let { timestamp: r3, code: a3 } = i3;
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, a3)) {
          common.updateSyncTime({ isSender: true, sentTime: r3, io: e });
          let s3 = utils.isArray(t2) ? t2 : [t2], i4 = { name: MESSAGE_TYPE.COMMAND_CONVERSATION_TAG_REMOVE, content: { tags: s3 } };
          o(i4), n2();
        } else {
          let e2 = common.getError(a3);
          s2(e2);
        }
      });
    }), R = () => utils.deferred((t2, n2) => {
      let s2 = common.check(e, {}, {});
      if (!utils.isEmpty(s2)) return n2(s2);
      let { id: o2 } = e.getCurrentUser(), i2 = { topic: COMMAND_TOPICS.TAG_QUERY, userId: o2 };
      e.sendCommand(SIGNAL_CMD.QUERY, i2, (e2) => {
        let { timestamp: s3, code: o3, tags: i3 } = e2;
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, o3)) {
          let e3 = utils.map(i3, (e4) => {
            let t3 = CONVERSATION_TAG[e4.id] || {};
            return utils.extend(e4, t3), e4;
          });
          t2({ tags: e3 });
        } else {
          let e3 = common.getError(o3);
          n2(e3);
        }
      });
    }), A = (t2) => utils.deferred((n2, s2) => {
      let i2 = common.check(e, t2, FUNC_PARAM_CHECKER.ADD_CONVERSATION_TO_TAG);
      if (!utils.isEmpty(i2)) return s2(i2);
      let r2 = utils.clone(t2), { id: a2 } = e.getCurrentUser(), d2 = utils.map(r2.conversations, (e2) => ({ conversationId: e2.conversationId, conversationType: e2.conversationType }));
      r2 = utils.extend(r2, { conversations: d2 });
      let c2 = { topic: COMMAND_TOPICS.CONVERSATION_TAG_ADD, userId: a2, tag: r2 };
      e.sendCommand(SIGNAL_CMD.QUERY, c2, (i3) => {
        let { timestamp: r3, code: a3 } = i3;
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, a3)) {
          common.updateSyncTime({ isSender: true, sentTime: r3, io: e });
          let s3 = { name: MESSAGE_TYPE.COMMAND_ADD_CONVERSATION_TO_TAG, content: { id: t2.id, conversations: d2 } };
          o(s3), n2();
        } else {
          let e2 = common.getError(a3);
          s2(e2);
        }
      });
    }), N = (t2) => utils.deferred((n2, s2) => {
      let i2 = common.check(e, t2, FUNC_PARAM_CHECKER.REMOVE_CONVERSATION_FROM_TAG);
      if (!utils.isEmpty(i2)) return s2(i2);
      let r2 = utils.clone(t2), a2 = utils.map(r2.conversations, (e2) => ({ conversationId: e2.conversationId, conversationType: e2.conversationType }));
      r2 = utils.extend(r2, { conversations: a2 });
      let { id: d2 } = e.getCurrentUser(), c2 = { topic: COMMAND_TOPICS.CONVERSATION_TAG_REMOVE, userId: d2, tag: r2 };
      e.sendCommand(SIGNAL_CMD.QUERY, c2, (i3) => {
        let { timestamp: r3, code: d3 } = i3;
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, d3)) {
          common.updateSyncTime({ isSender: true, sentTime: r3, io: e });
          let s3 = { name: MESSAGE_TYPE.COMMAND_REMOVE_CONVERS_FROM_TAG, content: { id: t2.id, conversations: a2 } };
          o(s3), n2();
        } else {
          let e2 = common.getError(d3);
          s2(e2);
        }
      });
    });
    return { getConversations: i, removeConversation: a, insertConversation: d, getConversation: c, markUnread: O, disturbConversation: m, setTopConversation: p, getTopConversations: l, clearUnreadcount: E, getTotalUnreadcount: u, clearTotalUnreadcount: g, setDraft: T, getDraft: y, removeDraft: _, setAllDisturb: C, getAllDisturb: S, createConversationTag: f, destroyConversationTag: I, getConversationTags: R, addConversationsToTag: A, removeConversationsFromTag: N, getPublicConversations: r };
  }
  function MessageCacher() {
    let e = Cache(), t = ({ conversationType: e2, conversationId: t2 }) => `${e2}_${t2}`, n = (n2, s2) => {
      let o2 = utils.isArray(s2) ? s2 : [s2], i = t(n2), r = e.get(i);
      utils.isEmpty(r) && (r = []), r = r.concat(o2), r = utils.quickSort(r, (e2, t2) => e2.sentTime > t2.sentTime), 10 < r.length && (r.length = 10), e.set(i, r);
    }, s = (n2) => {
      let s2 = t(n2), o2 = e.get(s2);
      utils.isEmpty(o2) && (o2 = []);
      let i = utils.filter(o2, (e2) => utils.isEqual(e2.sentTime, n2.sentTime));
      return 0 < i.length;
    }, o = () => {
      e.clear();
    };
    return { add: n, isInclude: s, clear: o };
  }
  var add = (e, t) => {
    let n = get(e);
    n = utils.isEmpty(n) ? [] : n;
    let s = utils.find(n, ({ seq: e2 }) => utils.isEqual(e2, t.seq));
    utils.isEqual(s, -1) && (n.push(t), Storage.set(e, n));
  };
  var get = (e) => {
    let t = Storage.get(e);
    return utils.isEmpty(t) ? [] : t;
  };
  var remove = (e) => {
    Storage.remove(e);
  };
  var getAll$1 = () => Storage.getAll();
  var streamStorge = { get, add, remove, getAll: getAll$1 };
  function Message$1(e, t, n) {
    function s(t2) {
      return utils.deferred(async (n2, s2) => {
        let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.GETMSGS);
        if (!utils.isEmpty(o2)) return s2(o2);
        let { time: i2, conversationId: r2, conversationType: a2, count: d2 } = t2;
        if (d2 = d2 || 10, utils.isUndefined(i2)) {
          let { message: e2 } = await h(t2);
          i2 = e2.sentTime || 0;
        }
        let c2 = await l({ conversationType: a2, conversationId: r2, time: i2, count: d2 }), m2 = { messages: [], isFinished: true };
        0 < i2 && (m2 = await l({ conversationType: a2, conversationId: r2, time: i2 - 1, count: d2, order: MESSAGE_ORDER.FORWARD })), n2({ frontMessages: c2.messages, isFrontFinished: c2.isFinished, isBackFinished: m2.isFinished, backMessages: m2.messages });
      });
    }
    let o = MessageCacher();
    e.on(SIGNAL_NAME.CMD_RECEIVED, (s2, i2 = true) => {
      n.info({ tag: LOG_MODULE.MSG_RECEIVE, messageId: s2.messageId });
      let r2 = utils.isEqual(s2.conversationType, CONVERATION_TYPE.CHATROOM);
      if (r2) {
        let e2 = chatroomCacher$1.get(s2.conversationId);
        return e2.isJoined && t.emit(EVENT.MESSAGE_RECEIVED, [s2, true]);
      }
      if (utils.isEqual(s2.name, MESSAGE_TYPE.COMMAND_LOG_REPORT)) {
        let { content: e2, messageId: t2 } = s2;
        return utils.isEqual("Web", e2.platform) ? common.reportLogs({ logger: n, params: { ...e2, messageId: t2 } }) : void 0;
      }
      if (utils.isEqual(s2.name, MESSAGE_TYPE.COMMAND_STATUS_CHANGED)) {
        let { content: { is_online: n2 }, sender: e2 } = s2, o2 = e2.id, i3 = n2 ? USER_STATUS.ONLINE : USER_STATUS.OFFLINE;
        return t.emit(EVENT.USER_STATUS_CHANGED, { userId: o2, status: i3 });
      }
      if (utils.isEqual(s2.name, MESSAGE_TYPE.MODIFY)) {
        let { conversationType: e2, conversationId: n2, content: { content: o2, messageId: i3, sentTime: r3, name: a2 } } = s2, d2 = o2;
        if (utils.isBase64(o2)) {
          let e3 = utils.decodeBase64(o2);
          d2 = utils.parse(e3);
        }
        return t.emit(EVENT.MESSAGE_UPDATED, { conversationType: e2, conversationId: n2, messageId: i3, content: d2, name: a2 });
      }
      if (utils.isEqual(s2.name, MESSAGE_TYPE.COMMAND_MSG_SET_TOP)) {
        let { conversationType: e2, conversationId: n2, content: { msg_id: r3, action: a2 = 0 }, sender: o2, sentTime: i3 } = s2, d2 = utils.isEqual(MSG_TOP_ACTION_TYPE.ADD, a2);
        return t.emit(EVENT.MESSAGE_SET_TOP, { isTop: d2, message: { conversationType: e2, conversationId: n2, messageId: r3 }, operator: o2, createdTime: i3 });
      }
      if ((s2.isStatus || e.emit(SIGNAL_NAME.CMD_CONVERSATION_CHANGED, utils.clone(s2)), !utils.isEqual(s2.name, MESSAGE_TYPE.COMMAND_ADD_CONVERSATION_TO_TAG)) && !utils.isEqual(s2.name, MESSAGE_TYPE.COMMAND_CONVERSATION_TAG_REMOVE) && !utils.isEqual(s2.name, MESSAGE_TYPE.COMMAND_CONVERSATION_TAG_CREATE) && !utils.isEqual(s2.name, MESSAGE_TYPE.COMMAND_REMOVE_CONVERS_FROM_TAG)) {
        if (utils.isEqual(s2.name, MESSAGE_TYPE.COMMAND_DELETE_MSGS)) {
          let { content: { conversationId: e2, conversationType: n2, messages: o2 } } = s2;
          return t.emit(EVENT.MESSAGE_REMOVED, { conversationId: e2, conversationType: n2, messages: o2 });
        }
        if (!utils.isEqual(s2.name, MESSAGE_TYPE.COMMAND_MARK_UNREAD) && !utils.isEqual(s2.name, MESSAGE_TYPE.COMMAND_CLEAR_TOTALUNREAD) && !utils.isEqual(s2.name, MESSAGE_TYPE.COMMAND_ADD_CONVER) && !utils.isEqual(s2.name, MESSAGE_TYPE.COMMAND_REMOVE_CONVERS) && !utils.isEqual(s2.name, MESSAGE_TYPE.COMMAND_TOPCONVERS) && !utils.isEqual(s2.name, MESSAGE_TYPE.COMMAND_UNDISTURB) && !utils.isEqual(s2.name, MESSAGE_TYPE.CLEAR_UNREAD)) {
          if (utils.isEqual(s2.name, MESSAGE_TYPE.RECALL)) {
            let { conversationId: e2, conversationType: n2, content: o2, sender: i3 } = s2;
            return t.emit(EVENT.MESSAGE_RECALLED, { conversationId: e2, conversationType: n2, content: o2, sender: i3 });
          }
          if (utils.isEqual(s2.name, MESSAGE_TYPE.COMMAND_MSG_EXSET)) {
            let { content: e2 } = s2;
            return t.emit(EVENT.MESSAGE_REACTION_CHANGED, { ...e2 });
          }
          if (utils.isEqual(s2.name, MESSAGE_TYPE.CLEAR_MSG)) {
            let { content: { conversationType: e2, conversationId: n2, cleanTime: o2, senderId: i3 } } = s2;
            return utils.isEmpty(i3) ? t.emit(EVENT.MESSAGE_CLEAN, { conversationType: e2, conversationId: n2, cleanTime: o2 }) : t.emit(EVENT.MESSAGE_CLEAN_SOMEONE, { conversationType: e2, conversationId: n2, senderId: i3 });
          }
          if (utils.isEqual(s2.name, MESSAGE_TYPE.READ_MSG) || utils.isEqual(s2.name, MESSAGE_TYPE.READ_GROUP_MSG)) {
            let { conversationType: e2, conversationId: n2, content: { msgs: a2 }, sender: o2, isSender: i3, sentTime: r3 } = s2, d2 = { conversationType: e2, conversationId: n2, messages: a2, senderId: o2.id, isSender: i3, readTime: r3 };
            return t.emit(EVENT.MESSAGE_READ, d2);
          }
          if (utils.isEqual(MESSAGE_TYPE.STREAM_TEXT, s2.name)) {
            let { content: e2, is_finished: t2 } = s2.content, { messageId: n2 } = s2;
            t2 || streamStorge.add(n2, { content: e2, seq: 1 }), s2.content = utils.rename(s2.content, { is_finished: "isFinished", stream_id: "streamId" });
          }
          if (utils.isEqual(s2.name, MESSAGE_TYPE.STREAM_APPEND)) {
            let { content: e2, seq: n2, stream_id: o2, is_finished: i3 } = s2.content, r3 = streamStorge.get(o2);
            return utils.isEmpty(r3) ? void 0 : void (i3 ? (streamStorge.remove(o2), t.emit(EVENT.STREAM_COMPLETED, { messageId: o2, content: e2 })) : (t.emit(EVENT.STREAM_APPENDED, { messageId: o2, content: e2, seq: n2 }), streamStorge.add(o2, { content: e2, seq: n2 })));
          }
          if (!o.isInclude(s2)) {
            t.emit(EVENT.MESSAGE_RECEIVED, [s2, i2]);
            let { conversationId: e2, conversationType: n2 } = s2;
            o.add({ conversationId: e2, conversationType: n2 }, s2);
          }
        }
      }
    });
    let i = (t2) => {
      let n2 = e.getConfig();
      n2.isPC || e.emit(SIGNAL_NAME.CMD_RECEIVED, t2);
    }, r = [[CONVERATION_TYPE.PRIVATE, "p_msg"], [CONVERATION_TYPE.GROUP, "g_msg"], [CONVERATION_TYPE.CHATROOM, "c_msg"]], a = {};
    utils.forEach(r, (e2) => {
      a[e2[0]] = e2[1];
    });
    let d = {}, c = {}, m = (t2, s2 = {}) => utils.deferred((o2, i2) => {
      let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.SENDMSG, true);
      if (!utils.isEmpty(r2)) return i2({ error: r2 });
      let { lifeTime: m2, lifeTimeAfterRead: p2 } = t2;
      if (utils.isNumber(m2) && 0 > m2) return i2({ error: ErrorType.MESSAGE_LIFETIME_ERROR });
      if (utils.isNumber(p2) && 0 > p2) return i2({ error: ErrorType.MESSAGE_LIFETIME_AFTER_READ_ERROR });
      let { referMsg: l2 } = t2;
      if (!utils.isUndefined(l2)) {
        let { messageIndex: e2, messageId: t3 } = l2;
        if (utils.isUndefined(e2) || utils.isUndefined(t3)) return i2({ error: ErrorType.SEND_REFER_MESSAGE_ERROR });
      }
      let E2 = e.getCurrentUser() || {}, u2 = d[t2.tid];
      if (u2) return i2({ ...t2, sender: E2, error: ErrorType.MESSAGE_SEND_REPETITION });
      n.info({ tag: LOG_MODULE.MSG_SEND });
      let g2 = { onbefore: () => {
      } };
      utils.extend(g2, s2);
      let T2 = t2.tid || utils.getUUID(), y2 = c[T2] || utils.getUUID();
      c[T2] = y2, d[T2] = true;
      let _2 = utils.clone({ ...t2, clientMsgId: y2 }), { name: C2, conversationType: S2, conversationId: O2, isMass: f2 } = _2, I2 = common.getMsgFlag(C2, { isMass: f2 });
      utils.extend(_2, { flag: I2 });
      let R2 = a[S2];
      return utils.extend(_2, { topic: R2 }), utils.extend(t2, { tid: T2, sentState: MESSAGE_SENT_STATE.SENDING, sender: E2, isSender: true }), g2.onbefore(utils.clone(t2)), e.isConnected() ? void e.sendCommand(SIGNAL_CMD.PUBLISH, _2, ({ messageId: n2, sentTime: s3, code: r3, msg: a2, msgIndex: l3, memberCount: E3, modifiedMsg: u3 }) => {
        if (delete d[T2], r3) return utils.extend(t2, { error: { code: r3, msg: a2 }, sentState: MESSAGE_SENT_STATE.FAILED }), i2(utils.clone(t2));
        delete c[T2], u3 = u3 || {};
        let { msgContent: g3, msgType: y3 } = u3;
        y3 = y3 || t2.name, g3 = g3 || t2.content;
        let _3 = common.formatter.toMsg(I2);
        utils.extend(t2, { name: y3, content: g3, sentTime: s3, messageId: n2, ..._3, flags: I2, messageIndex: l3, sentState: MESSAGE_SENT_STATE.SUCCESS }), 0 < m2 && (t2.destroyTime = m2 + s3), 0 < p2 && (t2.lifeTimeAfterRead = p2);
        let C3 = e.getConfig();
        C3.isPC || utils.isEqual(S2, CONVERATION_TYPE.CHATROOM) || t2.isStatus || e.emit(SIGNAL_NAME.CMD_CONVERSATION_CHANGED, t2);
        let O3 = utils.isEqual(t2.conversationType, CONVERATION_TYPE.CHATROOM);
        if (O3) {
          let { conversationId: e2 } = t2, { msgs: n3 = [] } = chatroomCacher$1.get(e2);
          n3.push(t2.messageId), chatroomCacher$1.set(e2, { msgs: n3 });
        }
        let f3 = utils.isEqual(t2.conversationType, CONVERATION_TYPE.GROUP);
        f3 && (t2 = utils.extend(t2, { unreadCount: E3, readCount: 0 })), o2(t2);
      }) : (delete d[T2], i2({ ...t2, sentState: MESSAGE_SENT_STATE.FAILED, error: ErrorType.CONNECTION_NOT_READY }));
    }), p = (t2, s2 = {}) => utils.deferred((o2, i2) => {
      let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.SENDMSG);
      if (!utils.isEmpty(r2)) return i2(r2);
      n.info({ tag: LOG_MODULE.MSG_SEND_MASS });
      let a2 = { onprogress: () => {
      }, oncompleted: () => {
      } };
      utils.extend(a2, s2), t2 = utils.isArray(t2) ? t2 : [t2], t2 = utils.map(t2, (e2) => ({ isMass: true, ...e2 }));
      let d2 = [], c2 = t2.length;
      utils.iterator(t2, (e2, t3, n2) => {
        let i3 = () => n2 ? (o2(), a2.oncompleted({ messages: d2 })) : void t3(), r3 = (e3) => {
          d2.push(e3), a2.onprogress({ message: e3, count: d2.length, total: c2 }), i3();
        };
        m(e2, s2).then(r3, r3);
      });
    }), l = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.GETMSGS);
      if (!utils.isEmpty(o2)) return s2(o2);
      let { conversationId: i2 } = t2, { id: r2 } = e.getCurrentUser(), a2 = { time: 0, order: MESSAGE_ORDER.BACKWARD, count: 20, userId: r2, topic: COMMAND_TOPICS.HISTORY_MESSAGES, targetId: i2, names: [] };
      a2 = utils.extend(a2, t2), e.sendCommand(SIGNAL_CMD.QUERY, a2, (e2) => {
        let { messages: t3, code: o3, msg: i3 } = e2;
        return utils.isEqual(ErrorType.COMMAND_SUCCESS.code, o3) ? void // messageCacher.add(conversation, messages);
        (e2.messages = utils.map(t3, (e3) => {
          if (utils.isEqual(e3.name, MESSAGE_TYPE.STREAM_TEXT)) {
            let { content: { content: n3 }, messageId: t4 } = e3, s3 = streamStorge.get(t4), o4 = utils.map(s3, (e4) => e4.content).join("");
            utils.isEmpty(o4) || (e3.content.content = o4);
            let i4 = utils.max(s3), { content: { is_finished: r3 } } = e3;
            if (!utils.isEmpty(i4) && !r3) ;
            r3 && streamStorge.remove(e3.messageId), e3.content = utils.rename(e3.content, { is_finished: "isFinished", stream_id: "streamId" });
          }
          return e3;
        }), n2(e2)) : s2({ code: o3, msg: i3 });
      });
    }), E = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.GETMSG);
      if (!utils.isEmpty(o2)) return s2(o2);
      let i2 = e.getCurrentUser(), r2 = { topic: COMMAND_TOPICS.GET_MSG_BY_IDS, userId: i2.id };
      r2 = utils.extend(r2, t2), e.sendCommand(SIGNAL_CMD.QUERY, r2, (e2) => {
        let { messages: t3, code: o3, msg: i3 } = e2;
        return utils.isEqual(ErrorType.COMMAND_SUCCESS.code, o3) ? void n2({ messages: t3 }) : s2({ code: o3, msg: i3 });
      });
    }), u = (t2) => utils.deferred((s2, o2) => {
      let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.CLEARMSG);
      if (!utils.isEmpty(r2)) return o2(r2);
      n.info({ tag: LOG_MODULE.MSG_CLEAR, ...t2 });
      let a2 = { topic: COMMAND_TOPICS.CLEAR_MESSAGE, time: 0 };
      utils.extend(a2, t2), e.sendCommand(SIGNAL_CMD.QUERY, a2, ({ code: n2, timestamp: r3 }) => {
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, n2)) {
          common.updateSyncTime({ isSender: true, sentTime: r3, io: e });
          let n3 = { conversationType: t2.conversationType, conversationId: t2.conversationId, cleanTime: t2.time || 0 }, { senderId: o3 } = t2;
          utils.isUndefined(o3) || utils.extend(n3, { senderId: o3 });
          let a3 = { name: MESSAGE_TYPE.CLEAR_MSG, content: n3 };
          i(a3), s2();
        } else {
          let e2 = common.getError(n2);
          o2(e2);
        }
      });
    }), g = (t2) => utils.deferred((s2, o2) => {
      let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.REMOVE_MSGS);
      if (!utils.isEmpty(r2)) return o2(r2);
      t2 = utils.isArray(t2) ? t2 : [t2];
      let a2 = utils.quickSort(utils.clone(t2), (e2, t3) => e2.sentTime > t3.sentTime), d2 = a2[0] || { sentTime: -10 };
      n.info({ tag: LOG_MODULE.MSG_DELETE, time: d2.sentTime });
      let c2 = e.getCurrentUser(), m2 = { topic: COMMAND_TOPICS.REMOVE_MESSAGE, messages: t2, userId: c2.id };
      e.sendCommand(SIGNAL_CMD.QUERY, m2, ({ code: n2, timestamp: r3 }) => {
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, n2)) {
          common.updateSyncTime({ isSender: true, sentTime: r3, io: e });
          let n3 = utils.map(t2, (e2) => {
            let { messageId: t3, tid: n4, conversationType: s3, conversationId: o4 } = e2;
            return { messageId: t3, tid: n4, conversationType: s3, conversationId: o4 };
          }), o3 = { name: MESSAGE_TYPE.COMMAND_DELETE_MSGS, content: { conversationType: d2.conversationType, conversationId: d2.conversationId, messages: n3 } };
          i(o3), s2();
        } else {
          let e2 = common.getError(n2);
          o2(e2);
        }
      });
    }), T = (t2) => utils.deferred((s2, o2) => {
      let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.RECALLMSG);
      if (!utils.isEmpty(r2)) return o2(r2);
      let a2 = { topic: COMMAND_TOPICS.RECALL };
      utils.extend(a2, t2), n.info({ tag: LOG_MODULE.MSG_RECALL, messageId: t2.messageId, sentTime: t2.sentTime }), e.sendCommand(SIGNAL_CMD.QUERY, a2, (n2) => {
        let { code: r3, timestamp: a3 } = n2;
        if (utils.isEqual(r3, ErrorType.COMMAND_SUCCESS.code)) {
          common.updateSyncTime({ isSender: true, sentTime: a3, io: e });
          let n3 = utils.clone(t2), { messageId: o3, sentTime: r4, exts: d3 } = t2, c2 = e.getCurrentUser();
          return utils.extend(n3, { name: MESSAGE_TYPE.RECALL, sender: c2, isSender: true, content: { messageId: o3, sentTime: r4, exts: d3 } }), i(n3), utils.clone(n3), delete n3.exts, utils.extend(n3, { name: MESSAGE_TYPE.RECALL_INFO }), s2(n3);
        }
        let { msg: d2 } = common.getError(r3);
        o2({ code: r3, msg: d2 });
      });
    }), y = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.READMESSAGE);
      if (!utils.isEmpty(o2)) return s2(o2);
      t2 = utils.isArray(t2) ? t2 : [t2], t2 = utils.map(t2, (e2) => {
        let { conversationType: t3, conversationId: n3, messageId: s3, sentTime: o3 } = e2;
        return { conversationType: t3, conversationId: n3, messageId: s3, sentTime: o3 };
      });
      let r2 = { topic: COMMAND_TOPICS.READ_MESSAGE, messages: t2 };
      e.sendCommand(SIGNAL_CMD.QUERY, r2, ({ code: s3, timestamp: o3 }) => {
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, s3)) {
          common.updateSyncTime({ isSender: true, sentTime: o3, io: e });
          let n3 = t2[0], s4 = { name: MESSAGE_TYPE.READ_MSG, conversationType: n3.conversationType, conversationId: n3.conversationId, sender: e.getCurrentUser(), isSender: true, sentTime: o3, content: { msgs: t2 } };
          i(s4);
        }
        n2();
      });
    }), _ = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.GET_MESSAGE_READ_DETAILS);
      if (!utils.isEmpty(o2)) return s2(o2);
      let i2 = { topic: COMMAND_TOPICS.GET_READ_MESSAGE_DETAIL, message: t2 };
      e.sendCommand(SIGNAL_CMD.QUERY, i2, (e2) => {
        delete e2.index;
        let { code: t3, msg: o3 } = e2;
        return utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3) ? void n2(e2) : s2({ code: t3, msg: o3 });
      });
    }), C = (t2) => utils.deferred((s2, o2) => {
      let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.UPDATEMESSAGE);
      if (!utils.isEmpty(r2)) return o2(r2);
      n.info({ tag: LOG_MODULE.MSG_UPDATE, messageId: t2.messageId });
      let a2 = { ...utils.clone(t2), name: MESSAGE_TYPE.MODIFY }, d2 = (e2 = {}) => {
        utils.extend(a2, e2), i(a2);
      };
      if (utils.isUndefined(t2.content)) return d2(), s2(a2);
      let c2 = { topic: COMMAND_TOPICS.UPDATE_MESSAGE, ...t2 };
      e.sendCommand(SIGNAL_CMD.QUERY, c2, (n2) => {
        let { code: i2, msg: r3 } = n2;
        if (!utils.isEqual(ErrorType.COMMAND_SUCCESS.code, i2)) return o2({ code: i2, msg: r3 });
        let a3 = e.getCurrentUser();
        d2({ sender: a3, isSender: true, isUpdated: true, content: { messageId: t2.messageId, content: t2.content, name: t2.msgName } }), s2();
      });
    }), S = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.GET_MENTIOIN_MESSAGES);
      if (!utils.isEmpty(o2)) return s2(o2);
      let i2 = { count: 20, order: MENTION_ORDER.BACKWARD, messageIndex: 0, onlyUnread: true }, r2 = e.getCurrentUser();
      utils.extend(i2, t2);
      let a2 = { topic: COMMAND_TOPICS.GET_MENTION_MSGS, userId: r2.id, ...i2 };
      e.sendCommand(SIGNAL_CMD.QUERY, a2, (e2) => {
        let { code: t3, msg: o3, isFinished: i3, msgs: r3 } = e2;
        return utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3) ? void n2({ isFinished: i3, msgs: r3 }) : s2({ code: t3, msg: o3 });
      });
    }), O = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.GET_FILE_TOKEN);
      if (!utils.isEmpty(o2)) return s2(o2);
      let { id: i2 } = e.getCurrentUser(), r2 = { topic: COMMAND_TOPICS.GET_FILE_TOKEN, ...t2, userId: i2 };
      e.sendCommand(SIGNAL_CMD.QUERY, r2, ({ cred: e2, code: t3 }) => {
        e2 = e2 || {}, n2(e2);
      });
    }), f = (t2, n2, s2 = {}) => {
      function o2(e2, t3) {
        let { content: n3 } = t3, s3 = { onprogress: ({ percent: e3 }) => {
          d2.onprogress({ percent: e3, message: t3 });
        }, oncompleted: ({ url: e3 }) => {
          if (!utils.isInclude([MESSAGE_TYPE.VOICE], l2)) {
            let e4 = n3.size || n3.file.size, s4 = e4 / 1024;
            utils.extend(t3.content, { size: s4.toFixed(2) });
          }
          utils.extend(t3.content, { url: e3 }), delete t3.content.file, d2.oncompleted(t3);
        }, onerror: (e3) => {
          d2.onerror(ErrorType.UPLOADING_FILE_ERROR, e3);
        } };
        p2.exec(n3, e2, s3);
      }
      let { uploadType: i2, upload: r2, fileCompressLimit: a2 } = e.getConfig(), d2 = { onprogress: () => {
      }, onerror: () => {
      } };
      utils.extend(d2, s2);
      let { fileType: c2, scale: m2 } = t2, p2 = Uploder(r2, { type: i2 }), { name: l2, content: E2 } = n2, u2 = E2.file || { name: "" }, g2 = u2.name || E2.tempPath;
      g2 = g2 || "";
      let T2 = g2.split("."), y2 = T2[T2.length - 1];
      O({ type: c2, ext: y2 }).then((e2) => {
        let { type: t3 } = e2;
        if (utils.isEqual(ErrorType.COMMAND_FAILED.code, e2.code)) return d2.onerror(ErrorType.COMMAND_FAILED);
        if (!utils.isEqual(t3, i2)) return d2.onerror(ErrorType.UPLOAD_PLUGIN_NOTMATCH);
        let s3 = utils.extend(e2, { file: E2.file, scale: m2, fileCompressLimit: a2 });
        if (utils.isEqual(l2, MESSAGE_TYPE.IMAGE)) {
          let { thumbnail: t4 } = E2;
          if (t4) return o2(e2, n2);
          O({ type: c2, ext: y2 }).then((t5) => utils.isEqual(ErrorType.COMMAND_FAILED.code, t5.code) ? d2.onerror(ErrorType.COMMAND_FAILED) : void common.uploadThumbnail(r2, { ...s3, ...t5, content: E2 }, (t6, s4, i3) => {
            let { height: r3, width: a3, isUniWebThumbnail: d3 } = i3;
            utils.extend(n2.content, { thumbnail: s4, height: r3, width: a3, type: i3.type }), o2({ ...e2, isUniWebThumbnail: d3 }, n2);
          }));
        }
        if (utils.isEqual(l2, MESSAGE_TYPE.VIDEO)) {
          let { poster: t4 } = E2;
          if (t4) return o2(e2, n2);
          O({ type: c2, ext: "png" }).then((t5) => utils.isEqual(ErrorType.COMMAND_FAILED.code, t5.code) ? d2.onerror(ErrorType.COMMAND_FAILED) : void common.uploadFrame(r2, { ...s3, ...t5, content: E2 }, (t6, s4, i3) => {
            let { height: r3, width: a3, duration: d3 } = i3;
            utils.extend(n2.content, { poster: s4, height: r3, width: a3, duration: d3 }), o2(e2, n2);
          }));
        }
        utils.isInclude([MESSAGE_TYPE.FILE, MESSAGE_TYPE.VOICE], l2) && o2(e2, n2);
      });
    }, I = (t2, s2 = {}) => {
      t2 = utils.extend(t2, { name: MESSAGE_TYPE.FILE });
      let o2 = { fileType: FILE_TYPE.FILE };
      return utils.deferred((i2, r2) => {
        let a2 = common.check(e, t2, FUNC_PARAM_CHECKER.SEND_FILE_MESSAGE, true), { uploadType: d2 } = e.getConfig();
        if (utils.isEqual(d2, UPLOAD_TYPE.NONE) && (a2 = ErrorType.UPLOAD_PLUGIN_ERROR), !utils.isEmpty(a2)) return r2({ error: a2 });
        n.info({ tag: LOG_MODULE.MSG_SEND_FILE, type: FILE_TYPE.FILE });
        let c2 = s2.onbefore || utils.noop, p2 = t2.tid || utils.getUUID();
        utils.extend(t2, { tid: p2, sentState: MESSAGE_SENT_STATE.SENDING });
        let { size: l2 = 0 } = t2.content, E2 = utils.clone(t2);
        return E2.content = { ...t2.content, size: l2 }, c2(E2), e.isConnected() ? void f(o2, t2, { onprogress: s2.onprogress, oncompleted: (e2) => {
          delete e2.content.tempPath, e2.content.size = l2, m(e2).then(i2, r2);
        }, onerror: (e2) => utils.isEqual(e2.code, ErrorType.COMMAND_FAILED.code) ? r2({ tid: p2, sentState: MESSAGE_SENT_STATE.FAILED, error: ErrorType.COMMAND_FAILED }) : void s2.onerror(e2, t2) }) : r2({ tid: p2, sentState: MESSAGE_SENT_STATE.FAILED, error: ErrorType.CONNECTION_NOT_READY });
      });
    }, R = (t2, s2 = {}) => {
      t2 = utils.extend(t2, { name: MESSAGE_TYPE.IMAGE });
      let o2 = { fileType: FILE_TYPE.IMAGE, scale: t2.scale };
      return utils.deferred((i2, r2) => {
        let a2 = common.check(e, t2, FUNC_PARAM_CHECKER.SEND_FILE_MESSAGE, true), { uploadType: d2 } = e.getConfig();
        if (utils.isEqual(d2, UPLOAD_TYPE.NONE) && (a2 = ErrorType.UPLOAD_PLUGIN_ERROR), !utils.isEmpty(a2)) return r2({ error: a2 });
        n.info({ tag: LOG_MODULE.MSG_SEND_FILE, type: FILE_TYPE.IMAGE });
        let c2 = s2.onbefore || utils.noop, p2 = t2.tid || utils.getUUID();
        return utils.extend(t2, { tid: p2, sentState: MESSAGE_SENT_STATE.SENDING }), c2(t2), e.isConnected() ? void f(o2, t2, { onprogress: s2.onprogress, oncompleted: (e2) => {
          delete e2.content.tempPath, m(e2).then(i2, r2);
        }, onerror: (e2) => utils.isEqual(e2.code, ErrorType.COMMAND_FAILED.code) ? r2({ tid: p2, sentState: MESSAGE_SENT_STATE.FAILED, error: ErrorType.COMMAND_FAILED }) : void s2.onerror(e2, t2) }) : r2({ tid: p2, sentState: MESSAGE_SENT_STATE.FAILED, error: ErrorType.CONNECTION_NOT_READY });
      });
    }, A = (t2, s2 = {}) => {
      t2 = utils.extend(t2, { name: MESSAGE_TYPE.VOICE });
      let o2 = { fileType: FILE_TYPE.AUDIO };
      return utils.deferred((i2, r2) => {
        let a2 = common.check(e, t2, FUNC_PARAM_CHECKER.SEND_FILE_MESSAGE, true), { uploadType: d2 } = e.getConfig();
        if (utils.isEqual(d2, UPLOAD_TYPE.NONE) && (a2 = ErrorType.UPLOAD_PLUGIN_ERROR), !utils.isEmpty(a2)) return r2({ error: a2 });
        n.info({ tag: LOG_MODULE.MSG_SEND_FILE, type: FILE_TYPE.AUDIO });
        let c2 = s2.onbefore || utils.noop, p2 = t2.tid || utils.getUUID();
        return utils.extend(t2, { tid: p2, sentState: MESSAGE_SENT_STATE.SENDING }), c2(t2), e.isConnected() ? void f(o2, t2, { onprogress: s2.onprogress, oncompleted: (e2) => {
          delete e2.content.tempPath, m(e2).then(i2, r2);
        }, onerror: (e2) => utils.isEqual(e2.code, ErrorType.COMMAND_FAILED.code) ? r2({ tid: p2, sentState: MESSAGE_SENT_STATE.FAILED, error: ErrorType.COMMAND_FAILED }) : void s2.onerror(e2, t2) }) : r2({ tid: p2, sentState: MESSAGE_SENT_STATE.FAILED, error: ErrorType.CONNECTION_NOT_READY });
      });
    }, N = (t2, s2 = {}) => {
      t2 = utils.extend(t2, { name: MESSAGE_TYPE.VIDEO });
      let o2 = { fileType: FILE_TYPE.VIDEO, scale: t2.scale };
      return utils.deferred((i2, r2) => {
        let a2 = common.check(e, t2, FUNC_PARAM_CHECKER.SEND_FILE_MESSAGE, true), { uploadType: d2 } = e.getConfig();
        if (utils.isEqual(d2, UPLOAD_TYPE.NONE) && (a2 = ErrorType.UPLOAD_PLUGIN_ERROR), !utils.isEmpty(a2)) return r2({ error: a2 });
        n.info({ tag: LOG_MODULE.MSG_SEND_FILE, type: FILE_TYPE.VIDEO });
        let c2 = s2.onbefore || utils.noop, p2 = t2.tid || utils.getUUID();
        return utils.extend(t2, { tid: p2, sentState: MESSAGE_SENT_STATE.SENDING }), c2(t2), e.isConnected() ? void f(o2, t2, { onprogress: s2.onprogress, oncompleted: (e2) => {
          delete e2.content.tempPath, m(e2).then(i2, r2);
        }, onerror: (e2) => utils.isEqual(e2.code, ErrorType.COMMAND_FAILED.code) ? r2({ tid: p2, sentState: MESSAGE_SENT_STATE.FAILED, error: ErrorType.COMMAND_FAILED }) : void s2.onerror(e2, t2) }) : r2({ tid: p2, sentState: MESSAGE_SENT_STATE.FAILED, error: ErrorType.CONNECTION_NOT_READY });
      });
    }, M = (t2, s2 = {}) => utils.deferred((o2, i2) => {
      let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.SEND_MERGE_MESSAGE);
      if (!utils.isEmpty(r2)) return i2({ error: r2 });
      n.info({ tag: LOG_MODULE.MSG_SEND_MERGE });
      let { conversationType: a2, conversationId: d2, conversationTitle: c2, conversationPortrait: p2, messages: l2, previewList: E2, title: u2, lifeTime: g2, lifeTimeAfterRead: T2 } = t2;
      if (20 < l2.length) return i2({ error: ErrorType.TRANSFER_MESSAGE_COUNT_EXCEED });
      let y2 = { channelType: CONVERATION_TYPE.PRIVATE, targetId: "" }, _2 = [];
      l2 = utils.map(l2, (e2) => (utils.extend(y2, { channelType: e2.conversationType, targetId: e2.conversationId }), { msgId: e2.messageId, msgTime: e2.sentTime, msgIndex: e2.messageIndex })), utils.forEach(l2, ({ msgId: e2 }) => {
        _2.push(e2);
      });
      let C2 = e.getCurrentUser();
      utils.extend(y2, { userId: C2.id, msgs: l2 });
      let S2 = { conversationId: d2, conversationType: a2, conversationTitle: c2, conversationPortrait: p2, name: MESSAGE_TYPE.MERGE, mergeMsg: y2, lifeTime: g2, lifeTimeAfterRead: T2, content: { conversationType: y2.channelType, conversationId: y2.targetId, previewList: E2, messageIdList: _2, title: u2 } };
      return m(S2, s2).then(o2, i2);
    }), v = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.GET_MERGE_MESSAGES);
      if (!utils.isEmpty(o2)) return s2(o2);
      let i2 = { time: 0, order: MESSAGE_ORDER.FORWARD, count: 20, topic: COMMAND_TOPICS.GET_MERGE_MSGS };
      utils.extend(i2, t2), e.sendCommand(SIGNAL_CMD.QUERY, i2, (e2) => {
        let { code: t3, msg: o3, isFinished: i3, messages: r2 } = e2;
        return utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3) ? void n2({ isFinished: i3, messages: r2 }) : s2({ code: t3, msg: o3 });
      });
    }), h = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.GET_FIRST_UNREAD_MSG);
      if (!utils.isEmpty(o2)) return s2(o2);
      let i2 = { ...t2, topic: COMMAND_TOPICS.GET_FIRST_UNREAD_MSG };
      e.sendCommand(SIGNAL_CMD.QUERY, i2, ({ code: e2, msg: t3 }) => {
        if (!utils.isEqual(ErrorType.COMMAND_SUCCESS.code, e2)) {
          let t4 = common.getError(e2);
          return s2(t4);
        }
        n2({ message: t3 });
      });
    }), D = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.SEARCH_MESSAGES);
      return utils.isEmpty(o2) ? s2(ErrorType.SDK_FUNC_NOT_DEFINED) : s2(o2);
    }), U = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.UPDATE_MESSAGE_ATTR);
      return utils.isEmpty(o2) ? s2(ErrorType.SDK_FUNC_NOT_DEFINED) : s2(o2);
    }), b = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.SET_MESSAGE_SEARCH_CONTENT);
      return utils.isEmpty(o2) ? s2(ErrorType.SDK_FUNC_NOT_DEFINED) : s2(o2);
    }), x = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.INSERT_MESSAGE);
      if (!utils.isEmpty(o2)) return s2(o2);
      let i2 = e.getCurrentUser(), { sender: r2 } = t2, a2 = utils.isEqual(i2.id, r2.id), d2 = utils.getUUID(), c2 = { tid: d2, ...t2, isSender: a2, sender: r2 };
      n2(c2);
    }), G = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.ADD_MSG_REACTION);
      if (!utils.isEmpty(o2)) return s2(o2);
      let { id: i2 } = e.getCurrentUser(), r2 = { topic: COMMAND_TOPICS.ADD_MSG_REACTION, ...t2, userId: i2 };
      e.sendCommand(SIGNAL_CMD.QUERY, r2, (t3) => {
        let { code: o3, msg: i3, timestamp: r3 } = t3;
        return utils.isEqual(ErrorType.COMMAND_SUCCESS.code, o3) ? void (common.updateSyncTime({ isSender: true, sentTime: r3, io: e }), n2()) : s2({ code: o3, msg: i3 });
      });
    }), k = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.REMOVE_MSG_REACTION);
      if (!utils.isEmpty(o2)) return s2(o2);
      let { id: i2 } = e.getCurrentUser(), r2 = { topic: COMMAND_TOPICS.REMOVE_MSG_REACTION, ...t2, userId: i2 };
      e.sendCommand(SIGNAL_CMD.QUERY, r2, (t3) => {
        let { code: o3, msg: i3, timestamp: r3 } = t3;
        return utils.isEqual(ErrorType.COMMAND_SUCCESS.code, o3) ? void (common.updateSyncTime({ isSender: true, sentTime: r3, io: e }), n2()) : s2({ code: o3, msg: i3 });
      });
    }), q = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.TRANSLATE);
      if (!utils.isEmpty(o2)) return s2(o2);
      let { content: i2 } = t2;
      if (utils.isEmpty(i2)) return n2(t2);
      let r2 = e.getCurrentUser(), a2 = { topic: COMMAND_TOPICS.BATCH_TRANSLATE, ...t2, userId: r2.id };
      e.sendCommand(SIGNAL_CMD.QUERY, a2, (e2) => {
        let { code: t3, msg: o3, trans: i3 } = e2;
        if (!utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3)) return s2({ code: t3, msg: o3 });
        let { items: r3 } = i3, a3 = {};
        utils.forEach(r3, (e3) => {
          let { key: t4, content: n3 } = e3;
          a3[t4] = n3;
        }), n2(a3);
      });
    }), L = {}, P = (e2) => {
      let { conversationId: t2, conversationType: n2 } = e2;
      return `${n2}_${t2}`;
    }, V = (t2, n2) => utils.deferred((s2, o2) => {
      let i2 = common.check(e, t2, FUNC_PARAM_CHECKER.SUBSCRIBE_MESSAGE);
      if (!utils.isEmpty(i2)) return o2(i2);
      let r2 = P(t2), a2 = L[r2];
      if (a2) return s2();
      a2 = { timer: 0, time: 0 }, L[r2] = a2;
      let d2 = { ms: 3e3 };
      utils.isObject(n2) && utils.isNumber(n2.ms) || (n2 = d2);
      let c2 = (t3) => {
        l(t3).then((t4) => {
          let { messages: n3 } = t4;
          n3 = n3 || [];
          let s3 = n3[n3.length - 1];
          s3 && (a2.time = s3.sentTime), utils.forEach(n3, (t5) => {
            e.emit(SIGNAL_NAME.CMD_RECEIVED, t5);
          });
        }).catch(utils.noop);
      }, m2 = { ...t2, time: 0 };
      c2(m2), a2.timer = setInterval(() => {
        let e2 = { ...t2, time: a2.time, count: 200, order: MESSAGE_ORDER.FORWARD };
        c2(e2);
      }, n2.ms);
    }), F = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.SUBSCRIBE_MESSAGE, true);
      if (!utils.isEmpty(o2)) return s2(o2);
      let i2 = P(t2), r2 = L[i2];
      r2 && (clearInterval(r2.timer), delete L[i2]), n2();
    }), H = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.SET_TOP_MESSAGE);
      if (!utils.isEmpty(o2)) return s2(o2);
      let { isTop: r2, conversationType: a2, conversationId: d2, messageId: c2 } = t2, m2 = e.getCurrentUser(), p2 = r2 ? COMMAND_TOPICS.SET_TOP_MSG : COMMAND_TOPICS.DEL_TOP_MSG, l2 = { topic: p2, conversationType: a2, conversationId: d2, messageId: c2, userId: m2.id, isTop: !!r2 };
      e.sendCommand(SIGNAL_CMD.QUERY, l2, (e2) => {
        let { code: t3, msg: o3 } = e2;
        if (!utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3)) return s2({ code: t3, msg: o3 });
        let p3 = { conversationType: a2, conversationId: d2, content: { msg_id: c2, action: r2 ? MSG_TOP_ACTION_TYPE.ADD : MSG_TOP_ACTION_TYPE.REMOVE }, sender: m2, name: MESSAGE_TYPE.COMMAND_MSG_SET_TOP, sentTime: Date.now() };
        i(p3), n2();
      });
    }), B = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.GET_TOP_MESSAGE);
      if (!utils.isEmpty(o2)) return s2(o2);
      let { conversationType: i2, conversationId: r2 } = t2, a2 = { topic: COMMAND_TOPICS.GET_TOP_MSG, conversationType: i2, conversationId: r2 };
      e.sendCommand(SIGNAL_CMD.QUERY, a2, (e2) => {
        let { code: t3, msg: o3, message: i3, operator: r3, createdTime: a3 } = e2;
        if (!utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3)) return s2({ code: t3, msg: o3 });
        let d2 = {};
        i3 && (d2 = { message: i3, operator: r3, createdTime: a3 }), n2(d2);
      });
    }), j = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.ADD_FAVORITE_MESSAGE);
      if (!utils.isEmpty(o2)) return s2(o2);
      let { messages: i2 } = t2, r2 = e.getCurrentUser(), a2 = { topic: COMMAND_TOPICS.MSG_ADD_FAVORITE, messages: i2, userId: r2.id };
      e.sendCommand(SIGNAL_CMD.QUERY, a2, (e2) => {
        let { code: t3, msg: o3 } = e2;
        return utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3) ? void n2() : s2({ code: t3, msg: o3 });
      });
    }), Y = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.ADD_FAVORITE_MESSAGE);
      if (!utils.isEmpty(o2)) return s2(o2);
      let { messages: i2 } = t2, r2 = e.getCurrentUser(), a2 = { topic: COMMAND_TOPICS.MSG_REMOVE_FAVORITE, messages: i2, userId: r2.id };
      e.sendCommand(SIGNAL_CMD.QUERY, a2, (e2) => {
        let { code: t3, msg: o3 } = e2;
        return utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3) ? void n2() : s2({ code: t3, msg: o3 });
      });
    }), w = (t2) => utils.deferred((n2, s2) => {
      let o2 = { limit: 20, offset: "" };
      utils.isObject(t2) || (t2 = o2);
      let { limit: i2 = 20, offset: r2 = "" } = t2, a2 = e.getCurrentUser(), d2 = { topic: COMMAND_TOPICS.MSG_QRY_FAVORITE, limit: i2, offset: r2, userId: a2.id };
      e.sendCommand(SIGNAL_CMD.QUERY, d2, (e2) => {
        let { code: t3, msg: o3, list: i3, offset: r3 } = e2;
        return utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3) ? void n2({ list: i3, offset: r3 }) : s2({ code: t3, msg: o3 });
      });
    }), Q = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.SEARCH_CONVERSATION_MSG);
      if (!utils.isEmpty(o2)) return s2(o2);
      let i2 = { count: 5 };
      i2 = utils.extend(i2, t2);
      let r2 = e.getCurrentUser(), a2 = { ...i2, topic: COMMAND_TOPICS.MSG_CONVERSATION_SEARCH, userId: r2.id };
      e.sendCommand(SIGNAL_CMD.QUERY, a2, (e2) => {
        let { code: t3, searchResult: o3, msg: i3 } = e2;
        return utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3) ? void n2(o3) : s2({ code: t3, msg: i3 });
      });
    }), K = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.SEARCH_GLOBAL_MSG);
      if (!utils.isEmpty(o2)) return s2(o2);
      let i2 = { count: 5 };
      i2 = utils.extend(i2, t2);
      let r2 = e.getCurrentUser(), a2 = { ...i2, topic: COMMAND_TOPICS.MSG_GLOBAL_SEARCH, userId: r2.id };
      e.sendCommand(SIGNAL_CMD.QUERY, a2, (e2) => {
        let { code: t3, searchResult: o3, msg: i3 } = e2;
        return utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3) ? void n2(o3) : s2({ code: t3, msg: i3 });
      });
    });
    return { sendMessage: m, sendMassMessage: p, getMessages: l, removeMessages: g, getMessagesByIds: E, clearMessage: u, recallMessage: T, readMessage: y, getMessageReadDetails: _, updateMessage: C, insertMessage: x, updateMessageAttr: U, setSearchContent: b, getMentionMessages: S, getFileToken: O, sendFileMessage: I, sendImageMessage: R, sendVoiceMessage: A, sendVideoMessage: N, sendMergeMessage: M, getMergeMessages: v, getFirstUnreadMessage: h, searchMessages: D, addMessageReaction: G, removeMessageReaction: k, subscribeMessage: V, unsubscribeMessage: F, translate: q, setTopMessage: H, getTopMessage: B, addFavoriteMessages: j, removeFavoriteMessages: Y, getFavoriteMessages: w, getContextMessages: s, searchConversationMsgsFromCloud: Q, searchGlobalMsgsFromCloud: K, _uploadFile: f };
  }
  function Socket$1(e, t, n) {
    CONNECT_STATE.DISCONNECTED, e.on(SIGNAL_NAME.CONN_CHANGED, (e2) => {
      let { state: s2, code: o2 = "", user: i2 = {} } = e2;
      n.info({ tag: LOG_MODULE.CON_STATUS, state: s2, code: o2, userId: i2.id }), t.emit(EVENT.STATE_CHANGED, e2);
    });
    let s = (t2) => utils.deferred(async (s2, o2) => {
      let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.CONNECT, true);
      if (!utils.isEmpty(r2)) return o2(r2);
      let a2 = await i(), { token: d2 = "" } = t2;
      return d2 = d2.trim(), t2 = utils.extend(t2, { token: d2, deviceId: a2.id }), e.isNeedConnect() ? void (n.info({ tag: LOG_MODULE.CON_CONNECT }), e.connect(t2, ({ error: t3, user: n2, next: i2 }) => {
        let { code: r3, msg: a3 } = t3;
        if (utils.isEqual(r3, ErrorType.CONNECT_SUCCESS.code)) {
          let t4 = e.getConfig();
          return t4.isPC ? (utils.extend(n2, { code: r3, next: i2 }), s2(n2)) : (i2(), s2(n2));
        }
        o2({ code: r3, msg: a3 });
      })) : o2(ErrorType.REPREAT_CONNECTION);
    }), o = () => utils.deferred((t2) => {
      n.info({ tag: LOG_MODULE.CON_DISCONNECT }), e.disconnect();
      let s2 = e.getConfig();
      s2.isPC || e.emit(SIGNAL_NAME.CLIENT_CLEAR_MEMORY_CACHE, {}), t2();
    }), i = () => utils.deferred((e2, t2) => {
      let n2 = Storage.get(STORAGE.APP_DEVICE), s2 = n2.id || "";
      return utils.isEmpty(s2) && (s2 = utils.getDeviceID(), Storage.set(STORAGE.APP_DEVICE, { id: s2 })), e2({ id: s2 });
    }), r = (t2) => {
      utils.isFunction(t2) || (t2 = utils.noop), e.setServerUrlProider(t2);
    }, a = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.UPLOAD_PUSH_TOKEN);
      if (!utils.isEmpty(o2)) return s2(o2);
      let { id: i2 } = e.getCurrentUser(), r2 = { topic: COMMAND_TOPICS.UPLOAD_PUSH_TOKEN, ...t2, userId: i2 };
      e.sendCommand(SIGNAL_CMD.QUERY, r2, (e2) => {
        let { code: t3, msg: o3 } = e2;
        return utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3) ? void n2() : s2({ code: t3, msg: o3 });
      });
    }), d = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.SWITCH_PUSH);
      if (!utils.isEmpty(o2)) return s2(o2);
      let { id: i2 } = e.getCurrentUser(), r2 = { topic: COMMAND_TOPICS.SWITCH_PUSH, ...t2, userId: i2 };
      e.sendCommand(SIGNAL_CMD.QUERY, r2, (e2) => {
        let { code: t3, msg: o3 } = e2;
        return utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3) ? void n2() : s2({ code: t3, msg: o3 });
      });
    }), c = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.GET_USER_STATUS);
      if (!utils.isEmpty(o2)) return s2(o2);
      let { id: i2 } = e.getCurrentUser(), { userIds: r2 } = t2;
      r2 = utils.map(r2, (e2) => e2.toString());
      let a2 = { topic: COMMAND_TOPICS.GET_USER_STATUS, userIds: r2, userId: i2 };
      e.sendCommand(SIGNAL_CMD.QUERY, a2, (e2) => {
        let { code: t3, msg: o3, users: i3 } = e2;
        return utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3) ? void n2({ users: i3 }) : s2({ code: t3, msg: o3 });
      });
    }), m = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.SUB_USER_STATUS);
      if (!utils.isEmpty(o2)) return s2(o2);
      let { id: i2 } = e.getCurrentUser(), r2 = { topic: COMMAND_TOPICS.SUB_USER_STATUS, ...t2, userId: i2 };
      e.sendCommand(SIGNAL_CMD.QUERY, r2, (e2) => {
        let { code: t3, msg: o3, users: i3 } = e2;
        return utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3) ? void n2({ users: i3 }) : s2({ code: t3, msg: o3 });
      });
    });
    return { connect: s, disconnect: o, setServerUrlProider: r, getDevice: i, isNeedConnect: e.isNeedConnect, isConnected: e.isConnected, getCurrentUser: e.getCurrentUser, setConnectParams: e.setConnectParams, uploadPushToken: a, switchPush: d, getUserStatus: c, subUserStatus: m };
  }
  var cacher = Cache();
  var heap = ({ chatroomId: e, attrs: t }) => {
    let n = [], s = [], { attrs: o } = cacher.get(e);
    return o = o || [], utils.forEach(t, (e2) => {
      let { key: t2, value: i, updateTime: r, userId: a, type: d } = e2, c = { key: t2, value: i, updateTime: r, userId: a }, m = utils.find(o, (e3) => utils.isEqual(e3.key, t2));
      utils.isEqual(m, -1) && utils.isEqual(d, CHATROOM_ATTR_OP_TYPE.ADD) && o.push(c), !utils.isEqual(m, -1) && utils.isEqual(d, CHATROOM_ATTR_OP_TYPE.ADD) && o.splice(m, 1, c), utils.isEqual(d, CHATROOM_ATTR_OP_TYPE.DEL) ? (o.splice(m, 1), delete c.value, n.push(c)) : s.push(c);
    }), cacher.set(e, { attrs: o }), { updates: s, dels: n };
  };
  var removeAll = (e) => {
    cacher.remove(e);
  };
  var getAll = (e) => {
    let { id: t } = e, n = cacher.get(t), { attrs: s = [] } = n;
    return { id: t, attributes: s };
  };
  var removeAttrs = (e) => {
    let { id: t, attributes: n } = e, s = utils.map(n, (e2) => ({ ...e2, type: CHATROOM_ATTR_OP_TYPE.DEL }));
    heap({ chatroomId: t, attrs: s });
  };
  var getAttrs = (e) => {
    let { id: t, attributes: n } = e, { attrs: s = [] } = cacher.get(t), o = [];
    return utils.forEach(s, (e2) => {
      utils.forEach(n, (t2) => {
        utils.isEqual(t2.key, e2.key) && o.push(e2);
      });
    }), { id: t, attributes: o };
  };
  var attrCaher = { heap, removeAll, getAll, getAttrs, removeAttrs };
  function Chatroom$1(e, t, n) {
    function s(e2) {
      chatroomCacher$1.remove(e2), attrCaher.removeAll(e2);
    }
    function o(t2) {
      return utils.deferred((s2, o2) => {
        let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.JOINCHATROOM);
        if (!utils.isEmpty(r2)) return o2(r2);
        let { id: a2 } = t2, d2 = chatroomCacher$1.get(a2);
        if (d2.isJoined) return s2();
        let c2 = { ...utils.clone(t2), isAutoCreate: true };
        n.info({ tag: LOG_MODULE.CHATROOM_USER_JOIN, ...c2 }), i(c2, { success: s2, fail: o2 });
      });
    }
    function i(t2, s2) {
      let { id: o2 } = t2, i2 = { topic: COMMAND_TOPICS.JOIN_CHATROOM, chatroom: t2, conversationId: o2 }, r2 = t2.count;
      utils.isUndefined(r2) && (r2 = 50), chatroomCacher$1.set(t2.id, { isJoined: true }), e.sendCommand(SIGNAL_CMD.QUERY, i2, (i3) => {
        let { code: a2, timestamp: d2 } = i3;
        if (n.info({ tag: LOG_MODULE.CHATROOM_USER_JOIN, ...t2, code: a2 }), utils.isEqual(ErrorType.COMMAND_SUCCESS.code, a2)) {
          let n2 = chatroomCacher$1.get(t2.id), i4 = n2.syncMsgTime || 0, a3 = utils.isEqual(0, r2), c3 = i4;
          a3 && utils.isEqual(i4, 0) && (c3 = d2), 0 < c3 && (c3 += 1);
          let m2 = [{ name: SIGNAL_NAME.S_NTF, msg: { receiveTime: c3, isNotSync: a3, count: r2, type: NOTIFY_TYPE.CHATROOM, targetId: o2 } }, { name: SIGNAL_NAME.S_NTF, msg: { receiveTime: 0, type: NOTIFY_TYPE.CHATROOM_ATTR, targetId: o2 } }];
          return e.sync(m2), s2.success();
        }
        let c2 = common.getError(a2);
        s2.fail(c2);
      });
    }
    e.on(SIGNAL_NAME.CMD_CHATROOM_ATTR_RECEIVED, (e2) => {
      n.info({ tag: LOG_MODULE.CHATROOM_ATTR_RECEIVE, ...e2 });
      let { dels: s2, updates: o2 } = attrCaher.heap(e2), { chatroomId: i2 } = e2;
      utils.isEmpty(s2) || t.emit(EVENT.CHATROOM_ATTRIBUTE_DELETED, { id: i2, attributes: s2 }), utils.isEmpty(o2) || t.emit(EVENT.CHATROOM_ATTRIBUTE_UPDATED, { id: i2, attributes: o2 });
    }), e.on(SIGNAL_NAME.CMD_CHATROOM_DESTROY, (e2) => {
      n.info({ tag: LOG_MODULE.CHATROOM_DESTORYED, ...e2 }), t.emit(EVENT.CHATROOM_DESTROYED, e2);
    }), e.on(SIGNAL_NAME.CMD_CHATROOM_EVENT, (e2) => {
      let { type: o2, chatroomId: i2 } = e2;
      n.info({ tag: LOG_MODULE.CHATROOM_SERVER_EVENT, ...e2 }), (utils.isEqual(CHATROOM_EVENT_TYPE.FALLOUT, o2) || utils.isEqual(CHATROOM_EVENT_TYPE.QUIT, o2)) && (s(i2), t.emit(EVENT.CHATROOM_USER_QUIT, e2)), utils.isEqual(CHATROOM_EVENT_TYPE.KICK, o2) && (s(i2), t.emit(EVENT.CHATROOM_USER_KICKED, e2));
    }), e.on(SIGNAL_NAME.CMD_CHATROOM_REJOIN, () => {
      let e2 = chatroomCacher$1.getAll(), t2 = [];
      utils.forEach(e2, (e3, n2) => {
        t2.push(n2);
      }), n.info({ tag: LOG_MODULE.CHATROOM_USER_REJOIN, chatroomIds: t2 }), utils.iterator(t2, (e3, t3, n2) => {
        let s2 = { id: e3 }, o2 = () => {
          n2 || t3();
        };
        i(s2, { success: o2, fail: o2 });
      });
    });
    let r = (t2) => utils.deferred((s2, o2) => {
      let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.JOINCHATROOM);
      if (!utils.isEmpty(r2)) return o2(r2);
      let { id: a2 } = t2, d2 = chatroomCacher$1.get(a2);
      if (d2.isJoined) return s2();
      let c2 = { ...utils.clone(t2), isAutoCreate: false };
      n.info({ tag: LOG_MODULE.CHATROOM_USER_JOIN, ...c2 }), i(c2, { success: s2, fail: o2 });
    }), a = (t2) => utils.deferred((o2, i2) => {
      let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.QUITCHATROOM);
      if (!utils.isEmpty(r2)) return i2(r2);
      let a2 = chatroomCacher$1.get(t2.id);
      if (!a2.isJoined) return o2();
      n.info({ tag: LOG_MODULE.CHATROOM_USER_QUIT, ...t2 });
      let d2 = { topic: COMMAND_TOPICS.QUIT_CHATROOM, chatroom: t2 };
      e.sendCommand(SIGNAL_CMD.QUERY, d2, ({ code: e2 }) => {
        if (n.info({ tag: LOG_MODULE.CHATROOM_USER_QUIT, ...t2, code: e2 }), utils.isEqual(ErrorType.COMMAND_SUCCESS.code, e2)) return s(t2.id), o2();
        let r3 = common.getError(e2);
        i2(r3);
      });
    }), d = (t2) => (t2 = utils.clone(t2), utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.SET_CHATROOM_ATTRS);
      if (!utils.isEmpty(o2)) return s2(o2);
      let { options: i2 } = t2;
      utils.isObject(i2) || (i2 = {});
      let { notify: r2 } = i2;
      if (!utils.isUndefined(r2) && !utils.isString(r2)) {
        let e2 = ErrorType.ILLEGAL_TYPE_PARAMS;
        return s2({ code: e2.code, msg: `notify ${e2.msg}\uFF0C\u5FC5\u987B\u662F String \u7C7B\u578B` });
      }
      t2 = utils.extend(t2, { options: i2 });
      let a2 = { topic: COMMAND_TOPICS.SET_CHATROOM_ATTRIBUTES, chatroom: t2 };
      attrCaher.removeAttrs(t2), e.sendCommand(SIGNAL_CMD.QUERY, a2, (e2) => {
        let { code: t3, success: o3, fail: i3 } = e2;
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3)) return n2({ success: o3, fail: i3 });
        let r3 = common.getError(t3);
        s2(r3);
      });
    })), c = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.REMOVE_CHATROOM_ATTRS);
      if (!utils.isEmpty(o2)) return s2(o2);
      let { options: i2 } = t2;
      utils.isObject(i2) || (i2 = {});
      let { notify: r2 } = i2;
      if (!utils.isUndefined(r2) && !utils.isString(r2)) {
        let e2 = ErrorType.ILLEGAL_TYPE_PARAMS;
        return s2({ code: e2.code, msg: `notify ${e2.msg}\uFF0C\u5FC5\u987B\u662F String \u7C7B\u578B` });
      }
      t2 = utils.extend(t2, { options: i2 });
      let a2 = { topic: COMMAND_TOPICS.REMOVE_CHATROOM_ATTRIBUTES, chatroom: t2 };
      e.sendCommand(SIGNAL_CMD.QUERY, a2, (e2) => {
        let { code: o3, success: i3, fail: r3 } = e2;
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, o3)) return attrCaher.removeAttrs({ id: t2.id, attributes: i3 }), n2({ success: i3, fail: r3 });
        let a3 = common.getError(o3);
        s2(a3);
      });
    }), m = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.GET_CHATROOM_ATTRS);
      if (!utils.isEmpty(o2)) return s2(o2);
      let i2 = attrCaher.getAttrs(t2);
      n2(i2);
    }), p = (t2) => utils.deferred((n2, s2) => {
      let o2 = common.check(e, t2, FUNC_PARAM_CHECKER.GET_ALL_CHATROOM_ATTRS);
      if (!utils.isEmpty(o2)) return s2(o2);
      let i2 = attrCaher.getAll(t2);
      n2(i2);
    });
    return { joinChatroom: r, joinAndCreateChatroom: o, quitChatroom: a, setChatroomAttributes: d, getChatroomAttributes: m, removeChatroomAttributes: c, getAllChatRoomAttributes: p };
  }
  function Moment(e, t, n) {
    let s = (t2) => {
      let n2 = e.getConfig(), { currentDomain: s2 } = n2, { http: o2 } = utils.getProtocol(s2), i2 = s2.replace(/http:\/\/|https:\/\/|file:\/\/|wss:\/\/|ws:\/\//g, "");
      return `${o2}//${i2}/${t2}`;
    }, o = (t2, n2) => {
      let s2 = e.getCurrentUser({ ignores: [] }), { token: o2 } = s2, i2 = e.getConfig(), { appkey: r2 } = i2, a2 = { method: t2 }, d2 = { Appkey: r2, Authorization: o2 };
      return "POST" === t2 && (d2 = utils.extend(d2, { "Content-Type": "application/json" }), a2 = utils.extend(a2, { body: utils.toJSON(n2) })), a2.headers = d2, a2;
    }, i = (t2) => utils.deferred((n2, i2) => {
      let r2 = common.check(e, {}, FUNC_PARAM_CHECKER.ADD_MOMENT);
      if (!utils.isEmpty(r2)) return i2(r2);
      let { text: a2, medias: d2 } = t2;
      if (utils.isUndefined(a2) && utils.isUndefined(d2)) return i2(ErrorType.MOMENT_ADD_PARAM_ERROR);
      if (utils.isUndefined(a2) && !utils.isArray(d2)) return i2(ErrorType.MOMENT_ADD_PARAM_MDL_ERROR);
      utils.isUndefined(d2) && !utils.isUndefined(a2) && (a2 = a2.toString());
      let c2 = s("momentgateway/moments/add"), m2 = { text: a2, medias: d2 }, p2 = o("POST", { content: m2 });
      jrequest.requestNormal(c2, p2, { success: (e2) => {
        let { code: t3, data: s2 } = e2;
        if (!utils.isEqual(t3, RESPONSE_CODE.SUCCESS)) return i2(e2);
        let o2 = { ...s2, content: m2 };
        o2 = T(o2), n2(o2);
      }, fail: i2 });
    }), r = (t2) => utils.deferred((n2, i2) => {
      let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.REMOVE_MOMENT);
      if (!utils.isEmpty(r2)) return i2(r2);
      let a2 = s("momentgateway/moments/del"), { momentIds: d2 } = t2, c2 = o("POST", { moment_ids: d2 });
      jrequest.requestNormal(a2, c2, { success: (e2) => {
        let { code: t3 } = e2;
        return utils.isEqual(t3, RESPONSE_CODE.SUCCESS) ? void n2() : i2(e2);
      }, fail: i2 });
    }), a = (t2) => utils.deferred((n2, i2) => {
      let r2 = common.check(e, {}, FUNC_PARAM_CHECKER.GET_MOMENT_LIST);
      if (!utils.isEmpty(r2)) return i2(r2);
      t2 = t2 || { order: MOMENT_ORDER.DESC, start: 0, limit: 20, userId: "" }, 50 < t2.limit && (t2.limit = 50), utils.isEmpty(t2.userId) || (t2 = utils.rename(t2, { userId: "user_id" }));
      let a2 = utils.formatToQueryStr(t2), d2 = s(`momentgateway/moments/list?${a2}`), c2 = o("GET", t2);
      jrequest.requestNormal(d2, c2, { success: (e2) => {
        let { code: t3, data: s2 } = e2;
        if (!utils.isEqual(t3, RESPONSE_CODE.SUCCESS)) return i2(e2);
        let { items: o2, is_finished: r3 } = s2, a3 = utils.map(o2, (e3) => T(e3));
        n2({ moments: a3, isFinished: r3 });
      }, fail: i2 });
    }), d = (t2) => utils.deferred((n2, i2) => {
      let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.GET_MOMENT_INFO);
      if (!utils.isEmpty(r2)) return i2(r2);
      let { momentId: a2 } = t2, d2 = utils.formatToQueryStr({ moment_id: a2 }), c2 = s(`momentgateway/moments/info?${d2}`), m2 = o("GET", t2);
      jrequest.requestNormal(c2, m2, { success: (e2) => {
        let { code: t3, data: s2 } = e2;
        if (!utils.isEqual(t3, RESPONSE_CODE.SUCCESS)) return i2(e2);
        let o2 = T(s2);
        n2(o2);
      }, fail: i2 });
    }), c = (t2) => utils.deferred((n2, i2) => {
      let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.ADD_COMMENT);
      if (!utils.isEmpty(r2)) return i2(r2);
      let a2 = s("momentgateway/moments/comments/add"), { momentId: d2, parentCommentId: c2, content: m2 } = t2, p2 = { moment_id: d2, parent_comment_id: c2, content: m2 }, l2 = o("POST", p2);
      jrequest.requestNormal(a2, l2, { success: (e2) => {
        let { code: t3, data: s2 } = e2;
        if (!utils.isEqual(t3, RESPONSE_CODE.SUCCESS)) return i2(e2);
        let o2 = utils.extend(p2, s2), r3 = _(o2);
        n2(r3);
      }, fail: i2 });
    }), m = (t2) => utils.deferred((n2, i2) => {
      let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.REMOVE_COMMENT);
      if (!utils.isEmpty(r2)) return i2(r2);
      let a2 = s("momentgateway/moments/comments/del"), { momentId: d2, commentIds: c2 } = t2, m2 = o("POST", { moment_id: d2, comment_ids: c2 });
      jrequest.requestNormal(a2, m2, { success: (e2) => {
        let { code: t3 } = e2;
        return utils.isEqual(t3, RESPONSE_CODE.SUCCESS) ? void n2() : i2(e2);
      }, fail: i2 });
    }), p = (t2) => utils.deferred((n2, i2) => {
      let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.GET_COMMENT_LIST);
      if (!utils.isEmpty(r2)) return i2(r2);
      let a2 = { order: COMMENT_ORDER.DESC, start: 0, limit: 20 };
      a2 = utils.extend(a2, t2), 50 < a2.limit && (a2.limit = 50), a2 = utils.rename(a2, { momentId: "moment_id" });
      let d2 = utils.formatToQueryStr(a2), c2 = s(`momentgateway/moments/comments/list?${d2}`), m2 = o("GET", a2);
      jrequest.requestNormal(c2, m2, { success: (e2) => {
        let { code: t3, data: s2 } = e2;
        if (!utils.isEqual(t3, RESPONSE_CODE.SUCCESS)) return i2(e2);
        let { items: o2, is_finished: r3 } = s2, a3 = utils.map(o2, (e3) => _(e3));
        n2({ comments: a3, isFinished: r3 });
      }, fail: i2 });
    }), l = (t2) => utils.deferred((n2, i2) => {
      let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.ADD_REACTION);
      if (!utils.isEmpty(r2)) return i2(r2);
      let a2 = s("momentgateway/moments/reactions/add"), { momentId: d2, reaction: c2 } = t2, m2 = o("POST", { moment_id: d2, reaction: c2 });
      jrequest.requestNormal(a2, m2, { success: (e2) => {
        let { code: t3 } = e2;
        return utils.isEqual(t3, RESPONSE_CODE.SUCCESS) ? void n2() : i2(e2);
      }, fail: i2 });
    }), E = (t2) => utils.deferred((n2, i2) => {
      let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.DELETE_REACTION);
      if (!utils.isEmpty(r2)) return i2(r2);
      let a2 = s("momentgateway/moments/reactions/del"), { momentId: d2, reaction: c2 } = t2, m2 = o("POST", { moment_id: d2, reaction: c2 });
      jrequest.requestNormal(a2, m2, { success: (e2) => {
        let { code: t3 } = e2;
        return utils.isEqual(t3, RESPONSE_CODE.SUCCESS) ? void n2() : i2(e2);
      }, fail: i2 });
    }), u = (t2) => utils.deferred((n2, i2) => {
      let r2 = common.check(e, t2, FUNC_PARAM_CHECKER.GET_REACTION_LIST);
      if (!utils.isEmpty(r2)) return i2(r2);
      let a2 = utils.formatToQueryStr({ moment_id: t2.momentId }), d2 = s(`momentgateway/moments/reactions/list?${a2}`), c2 = o("GET", {});
      jrequest.requestNormal(d2, c2, { success: (e2) => {
        let { code: t3, data: s2 } = e2;
        if (!utils.isEqual(t3, RESPONSE_CODE.SUCCESS)) return i2(e2);
        let { items: o2 } = s2, r3 = utils.map(o2, (e3) => y(e3));
        n2({ reactions: r3 });
      }, fail: i2 });
    }), g = (e2) => utils.rename(e2, { user_id: "id", nickname: "name", updated_time: "updatedTime", user_type: "userType" }), T = (e2) => {
      let { moment_id: t2, content: i2 = {}, user_info: r2 = {}, reactions: n2, top_comments: s2, moment_time: o2 } = e2, { text: a2, medias: d2 } = i2;
      utils.isArray(d2) || (d2 = []), d2 = utils.map(d2, (e3) => utils.rename(e3, { snapshot_url: "snapshotUrl" }));
      let c2 = g(r2);
      utils.isArray(n2) || (n2 = []), n2 = utils.map(n2, (e3) => y(e3)), utils.isArray(s2) || (s2 = []);
      let m2 = utils.map(s2, (e3) => _(e3));
      return { momentId: t2, content: { text: a2, medias: d2 }, user: c2, reactions: n2, topComments: m2, momentTime: o2 };
    }, y = (e2) => {
      let { value: t2, timestamp: n2, user_info: s2 } = e2, o2 = g(s2);
      return { value: t2, timestamp: n2, user: o2 };
    }, _ = (e2) => {
      let { comment_id: t2, moment_id: n2, parent_comment_id: s2, content: o2, parent_user_info: i2, user_info: r2, comment_time: a2 } = e2, d2 = {};
      return i2 && i2.user_id && (d2 = g(i2)), { commentId: t2, momentId: n2, parentCommentId: s2 || "", content: o2, parentUser: d2, user: r2 ? g(r2) : {}, commentTime: a2 };
    };
    return { addMoment: i, removeMoment: r, getMoments: a, getMoment: d, addComment: c, removeComment: m, getComments: p, addReaction: l, removeReaction: E, getReactions: u };
  }
  var init$2 = ({ io: e, emitter: t, logger: n }) => {
    let s = Socket$1(e, t, n), o = Conversation$1(e, t), i = Message$1(e, t, n), r = Chatroom$1(e, t, n), a = Moment(e);
    return e.setConfig({ logger: n, $message: { insertBatchMsgs: (e2) => Promise.resolve() } }), { socket: s, conversation: o, message: i, chatroom: r, moment: a };
  };
  var Web = { init: init$2 };
  function Conversation(e, { conversationUtils: t, webAgent: n }) {
    let s = ["removeConversation", "clearUnreadcount", "getTotalUnreadcount", "clearTotalUnreadcount", "markUnread", "setDraft", "getDraft", "removeDraft", "insertConversation", "disturbConversation", "setTopConversation", "getTopConversations", "setAllDisturb", "getAllDisturb", "getAllDisturb", "createConversationTag", "destroyConversationTag", "getConversationTags", "addConversationsToTag", "removeConversationsFromTag", "_batchInsertConversations"], o = common.formatProvider(s, e);
    return o.getConversations = (n2 = {}) => e.getConversations(n2).then(({ conversations: e2, groups: s2, users: o2, friends: i, isFinished: r }) => {
      let a = tools.formatConversations({ conversations: e2, users: o2, groups: s2, friends: i });
      return utils.isUndefined(n2.conversationType) && t.add(a), { isFinished: r, conversations: utils.clone(a) };
    }), o.getConversation = (t2) => e.getConversation(t2).then((e2) => {
      let { conversation: t3, groups: n2, users: s2 } = e2, o2 = {};
      return t3.isNew || (o2 = tools.formatConversation({ conversation: t3, users: s2, groups: n2 })), { conversation: o2 };
    }), o;
  }
  function Message(e, { webAgent: t }) {
    let n = ["sendMessage", "updateMessageAttr", "removeMessages", "sendMassMessage", "getMessagesByIds", "clearMessage", "readMessage", "getMessageReadDetails", "updateMessage", "insertMessage", "getMentionMessages", "getFileToken", "sendFileMessage", "sendImageMessage", "sendVoiceMessage", "sendVideoMessage", "sendMergeMessage", "getMergeMessages", "setSearchContent", "addMessageReaction", "removeMessageReaction", "getFirstUnreadMessage"], s = common.formatProvider(n, e);
    return s.recallMessage = (e2) => t.recallMessage(e2), s.subscribeMessage = (e2) => t.subscribeMessage(e2), s.unsubscribeMessage = (e2) => t.unsubscribeMessage(e2), s.translate = (e2) => t.translate(e2), s.setTopMessage = (e2) => t.setTopMessage(e2), s.getTopMessage = (e2) => t.getTopMessage(e2), s.addFavoriteMessages = (e2) => t.addFavoriteMessages(e2), s.removeFavoriteMessages = (e2) => t.removeFavoriteMessages(e2), s.getFavoriteMessages = (e2) => t.getFavoriteMessages(e2), s.getContextMessages = (e2) => t.getContextMessages(e2), s.getMessages = (n2) => utils.deferred((s2, o) => {
      let { order: i = MESSAGE_ORDER.BACKWARD } = n2, r = { time: n2.time || 0, order: i, count: n2.count || 20, names: n2.names || [], conversationType: n2.conversationType, conversationId: n2.conversationId };
      return e.getMessages(r).then(({ messages: c = [], isFinished: i2, groups: a, senders: d }) => {
        let m = utils.filter(c, (e2) => utils.isEqual(e2.sentState, MESSAGE_SENT_STATE.SUCCESS)), p = () => {
          let e2 = tools.formatMsgs({ messages: c, senders: d, groups: a });
          s2({ isFinished: i2, messages: e2 });
        }, l = utils.isContinuous(m, "messageIndex"), E = c.length, u = i2 && r.count > E, g = tools.hasUncompletedStream(m);
        return u || !l || utils.isEqual(r.time, 0) || g ? utils.isEmpty(r.names) ? t.getMessages(n2).then((t2) => {
          let n3 = [], o2 = [];
          utils.forEach(t2.messages, (e2) => {
            let t3 = utils.find(c, (t4) => utils.isEqual(t4.messageId, e2.messageId)), s3 = c[t3];
            s3 || n3.push(e2);
            let { streams: i4 } = e2;
            if (s3) {
              let t4 = s3.streams || [];
              i4.length > t4.length && o2.push(e2);
            }
          }), e.insertBatchMsgs({ msgs: utils.clone(n3.concat(o2)) });
          let i3 = tools.formatMsgs({ messages: c, senders: d, groups: a }), r2 = n3.concat(i3);
          utils.forEach(o2, (e2) => {
            let { messageId: t3, streams: n4 } = e2, s3 = utils.find(r2, (e3) => utils.isEqual(e3.messageId, t3));
            -1 < s3 && utils.extend(r2[s3], { streams: n4 });
          }), r2 = utils.quickSort(r2, (e2, t3) => e2.sentTime < t3.sentTime), s2({ isFinished: t2.isFinished, messages: r2 });
        }, o) : p() : void p();
      });
    }), s.searchMessages = (t2) => e.searchMessages(t2).then((e2) => {
      let { total: t3, list: n2, groups: s2, senders: o, isFinished: i } = e2;
      return n2 = utils.map(n2, (e3) => {
        let { matchedList: t4, matchedCount: n3, conversationType: i2, conversationId: r } = e3, a = tools.formatMsgs({ messages: t4, senders: o, groups: s2 }), d = { conversation: { id: r, type: i2 }, users: o, groups: s2 }, c = tools.formatConversation(d), { conversationTitle: m, conversationPortrait: p, conversationExts: l } = c;
        return { matchedList: a, matchedCount: n3, conversationType: i2, conversationId: r, conversationTitle: m, conversationPortrait: p, conversationExts: l };
      }), { total: t3, list: n2, isFinished: i };
    }), s;
  }
  function Socket(e, { webAgent: t }) {
    let n = ["connect", "disconnect", "getDevice", "isConnected", "isNeedConnect", "getCurrentUser", "setConnectParams", "getUserStatus", "subUserStatus"], s = common.formatProvider(n, e);
    return s.setServerUrlProider = (e2) => t.setServerUrlProider(e2), s;
  }
  function Chatroom(e, { io: t, emitter: n, logger: s }) {
    function o(e2) {
      chatroomCacher$1.remove(e2), attrCaher.removeAll(e2);
    }
    t.on(SIGNAL_NAME.CMD_CHATROOM_ATTR_RECEIVED, (e2) => {
      s.info({ tag: LOG_MODULE.CHATROOM_ATTR_RECEIVE, ...e2 });
      let { dels: t2, updates: o2 } = attrCaher.heap(e2), { chatroomId: i2 } = e2;
      utils.isEmpty(t2) || n.emit(EVENT.CHATROOM_ATTRIBUTE_DELETED, { id: i2, attributes: t2 }), utils.isEmpty(o2) || n.emit(EVENT.CHATROOM_ATTRIBUTE_UPDATED, { id: i2, attributes: o2 });
    }), t.on(SIGNAL_NAME.CMD_CHATROOM_DESTROY, (e2) => {
      n.emit(EVENT.CHATROOM_DESTROYED, e2);
    }), t.on(SIGNAL_NAME.CMD_CHATROOM_EVENT, (e2) => {
      let { type: t2, chatroomId: s2 } = e2;
      (utils.isEqual(CHATROOM_EVENT_TYPE.FALLOUT, t2) || utils.isEqual(CHATROOM_EVENT_TYPE.QUIT, t2)) && (o(s2), n.emit(EVENT.CHATROOM_USER_QUIT, e2)), utils.isEqual(CHATROOM_EVENT_TYPE.KICK, t2) && (o(s2), n.emit(EVENT.CHATROOM_USER_KICKED, e2));
    });
    let i = (t2) => e.joinChatroom(t2), r = (t2) => e.joinAndCreateChatroom(t2), a = (t2) => e.quitChatroom(t2), d = (t2) => e.setChatroomAttributes(t2), c = (t2) => e.getChatroomAttributes(t2), m = (t2) => e.removeChatroomAttributes(t2), p = (t2) => e.getAllChatRoomAttributes(t2);
    return { joinChatroom: i, quitChatroom: a, joinAndCreateChatroom: r, setChatroomAttributes: d, getChatroomAttributes: c, removeChatroomAttributes: m, getAllChatRoomAttributes: p };
  }
  var init$1 = ({ appkey: e, io: t, emitter: n, web: s, client: o, logger: i }) => {
    let { SIGNAL_NAME: r } = ENUM;
    t.off(r.CMD_CONVERSATION_CHANGED), t.off(r.CONN_CHANGED), t.off(r.CMD_RECEIVED);
    let a = common.ConversationUtils(), d = JGChatPCClient.init(e, { ...s, emitter: n, io: t, ENUM, utils, common, MessageCacher, conversationUtils: a, chatroomCacher: chatroomCacher$1, tools, Storage, logger: i }), c = Socket(d.socket, { webAgent: s.socket }), m = Conversation(d.conversation, { webAgent: s.conversation, conversationUtils: a }), p = Message(d.message, { webAgent: s.message }), l = Chatroom(s.chatroom, { io: t, emitter: n });
    return t.setConfig({ isPC: true, $conversation: d.conversation, $socket: d.socket, $message: d.message, logger: i }), { socket: c, conversation: m, message: p, chatroom: l };
  };
  var Desktop = { init: init$1 };
  function RTCSignal({ io: e, emitter: t, logger: n }) {
    e.on(SIGNAL_NAME.CMD_RTC_INVITE_EVENT, (e2) => t.emit(EVENT.RTC_INVITE_EVENT, e2)), e.on(SIGNAL_NAME.CMD_RTC_ROOM_EVENT, (e2) => t.emit(EVENT.RTC_ROOM_EVENT, e2));
    let s = (t2) => utils.deferred((n2, s2) => {
      let o2 = e.getCurrentUser(), i2 = { topic: COMMAND_TOPICS.RTC_CREATE_ROOM, user: o2, room: t2 };
      e.sendCommand(SIGNAL_CMD.QUERY, i2, (e2) => {
        let { code: o3 } = e2;
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, o3)) return n2({ room: t2 });
        let i3 = common.getError(o3);
        s2(i3);
      });
    }), o = (t2) => utils.deferred((n2, s2) => {
      let o2 = e.getCurrentUser(), i2 = { topic: COMMAND_TOPICS.RTC_JOIN_ROOM, user: o2, room: t2 };
      e.sendCommand(SIGNAL_CMD.QUERY, i2, (e2) => {
        let { code: o3 } = e2;
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, o3)) return n2({ room: t2 });
        let i3 = common.getError(o3);
        s2(i3);
      });
    }), i = (t2) => utils.deferred((n2, s2) => {
      let o2 = e.getCurrentUser(), i2 = { topic: COMMAND_TOPICS.RTC_QUIT_ROOM, user: o2, room: t2 };
      e.sendCommand(SIGNAL_CMD.QUERY, i2, (e2) => {
        let { code: o3 } = e2;
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, o3)) return n2({ room: t2 });
        let i3 = common.getError(o3);
        s2(i3);
      });
    }), r = (t2) => utils.deferred((n2, s2) => {
      let o2 = e.getCurrentUser(), i2 = { topic: COMMAND_TOPICS.RTC_ACCEPT, user: o2, ...t2 };
      e.sendCommand(SIGNAL_CMD.QUERY, i2, (e2) => {
        let { code: t3 } = e2;
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3)) return n2(e2);
        let o3 = common.getError(t3);
        s2(o3);
      });
    }), a = (t2) => utils.deferred((n2, s2) => {
      let o2 = e.getCurrentUser(), i2 = { topic: COMMAND_TOPICS.RTC_HANGUP, user: o2, roomId: t2.id };
      e.sendCommand(SIGNAL_CMD.QUERY, i2, (e2) => {
        let { code: t3 } = e2;
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3)) return n2();
        let o3 = common.getError(t3);
        s2(o3);
      });
    }), d = (t2) => utils.deferred((n2, s2) => {
      let o2 = e.getCurrentUser(), i2 = { topic: COMMAND_TOPICS.RTC_QRY_ROOM, user: o2, room: t2 };
      e.sendCommand(SIGNAL_CMD.QUERY, i2, (e2) => {
        let { code: t3, room: o3 } = e2;
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3)) return n2({ ...o3 });
        let i3 = common.getError(t3);
        s2(i3);
      });
    }), c = (t2) => utils.deferred((n2, s2) => {
      let o2 = e.getCurrentUser(), i2 = { user: o2, room: t2, topic: COMMAND_TOPICS.RTC_PING };
      e.sendCommand(SIGNAL_CMD.QUERY, i2, (e2) => {
        let { code: o3 } = e2;
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, o3)) return n2({ room: t2 });
        let i3 = common.getError(o3);
        s2(i3);
      });
    }), m = (t2) => utils.deferred((n2, s2) => {
      let o2 = e.getCurrentUser(), i2 = { channel: RTC_CHANNEL.ZEGO, ...t2, topic: COMMAND_TOPICS.RTC_INVITE, user: o2 };
      e.sendCommand(SIGNAL_CMD.QUERY, i2, (e2) => {
        let { code: t3 } = e2;
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3)) return n2(e2);
        let o3 = common.getError(t3);
        s2(o3);
      });
    }), p = (t2) => utils.deferred((n2, s2) => {
      e.getCurrentUser();
      let o2 = { ...t2, topic: COMMAND_TOPICS.RTC_UPDATE_STATE };
      e.sendCommand(SIGNAL_CMD.QUERY, o2, (e2) => {
        let { code: t3 } = e2;
        if (utils.isEqual(ErrorType.COMMAND_SUCCESS.code, t3)) return n2();
        let o3 = common.getError(t3);
        s2(o3);
      });
    });
    return { createRTCRoom: s, joinRTCRoom: o, quitRTCRoom: i, queryRTCRoom: d, pingRTC: c, inviteRTC: m, acceptRTC: r, hangupRTC: a, updateRTCState: p, $emitter: t, isConnected: e.isConnected, getCurrentUser: e.getCurrentUser };
  }
  function DB$3(e) {
    function t() {
      utils.forEach(c, ({ name: e2, params: t2 }) => {
        u[e2](...t2);
      }), c = [];
    }
    function n(e2) {
      return d ? void (c = []) : void c.push(e2);
    }
    function s() {
      utils.forEach(r, (e2) => {
        let { name: t2, autoIncrement: n2 = true, indexs: s2 = [] } = e2;
        if (!a.objectStoreNames.contains(t2)) {
          let e3 = a.createObjectStore(t2, { autoIncrement: n2 });
          utils.forEach(s2, (t3) => {
            e3.createIndex(t3.name, t3.value);
          });
        }
      }), setTimeout(() => {
        t();
      }, 100);
    }
    let { name: o, version: i = 1, tables: r = {} } = e, a = {}, d = false, c = [], m = window.indexedDB.open(o, i);
    m.onerror = (t2) => {
      void 0, d = true;
    }, m.onsuccess = (n2) => {
      a = m.result, t();
    }, m.onupgradeneeded = (t2) => {
      a = m.result, s();
    };
    let p = (e2) => {
      let { name: t2, record: s2 } = e2;
      return utils.isUndefined(a.name) ? n({ name: "insert", params: [e2] }) : utils.deferred((e3, n2) => {
        let o2 = a.transaction([t2], "readwrite"), i2 = o2.objectStore(t2);
        o2.onsuccess = function() {
          e3();
        }, o2.onerror = function(t3) {
          n2(t3);
        }, s2 = utils.clone(s2), i2.add(s2);
      });
    }, l = (e2, t2) => {
      if (utils.isUndefined(a.name)) return n({ name: "search", params: [e2, t2] });
      let { name: s2, index: o2 = {} } = e2, { name: i2, type: r2, values: d2 = [] } = o2, c2 = IDBKeyRange[r2](...d2), m2 = a.transaction([s2]), p2 = m2.objectStore(s2), l2 = p2.index(i2), E2 = l2.openCursor(c2), u2 = [];
      E2.onsuccess = function(e3) {
        let n2 = e3.target.result;
        n2 ? (u2.push(n2.value), n2.continue()) : t2({ list: u2 });
      }, E2.onerror = function(e3) {
        t2({ list: [] }, e3);
      };
    }, E = (e2) => utils.isUndefined(a.name) ? n({ name: "remove", params: [e2] }) : utils.deferred((t2, n2) => {
      let { name: s2, index: o2 } = e2, i2 = a.transaction([s2], "readwrite"), r2 = i2.objectStore(s2), { name: d2, type: c2, values: m2 = [] } = o2, p2 = IDBKeyRange[c2](...m2), l2 = r2.index(d2), E2 = l2.openCursor(p2);
      E2.onsuccess = function() {
        var e3 = E2.result;
        e3 ? (e3.delete(), e3.continue()) : t2();
      }, E2.onerror = function(t3) {
        n2(t3);
      };
    }), u = { insert: p, search: l, remove: E };
    return u;
  }
  function DB$2(e) {
    let t = (e2) => {
    }, n = (e2, t2) => {
      t2({ list: [] });
    }, s = (e2) => {
    }, o = { insert: t, search: n, remove: s };
    return o;
  }
  var DB = DB$3;
  common.isUni() && (DB = DB$2);
  var DB$1 = DB;
  function Logger(e = {}) {
    let t = "LOGS", n = { TIME: "time", LEVEL: "level", T_L_GROUP: "time_level" }, { isConsole: d = true, appkey: s, sessionId: o, getCurrentUser: i, getVersion: r, serverList: a } = e, c = DB$1({ name: `_IMIIM_${s}`, tables: [{ name: "LOGS", indexs: [{ name: n.TIME, value: "time" }, { name: n.LEVEL, value: "level" }, { name: n.T_L_GROUP, value: ["time", "level"] }] }] }), m = () => {
      let e2 = 6048e5, s2 = Date.now() - 6048e5;
      c.remove({ name: t, index: { name: n.TIME, type: "upperBound", values: [s2, false] } });
    };
    m();
    let p = (e2, n2, s2) => {
      c.insert({ name: t, record: { sessionId: o, level: e2, time: n2, content: s2 } });
    }, l = (e2, t2) => {
      let n2 = Date.now();
      if (p(e2, n2, t2), d) {
        let e3 = utils.formatTime(n2), s2 = utils.toJSON(t2);
      }
    }, E = (e2) => {
      l(LOG_LEVEL.ERROR, e2);
    }, u = (e2) => {
      l(LOG_LEVEL.WARN, e2);
    }, g = (e2) => {
      l(LOG_LEVEL.FATAL, e2);
    }, T = (e2) => {
      l(LOG_LEVEL.INFO, e2);
    }, y = ({ start: e2, end: o2, messageId: r2 }) => {
      let d2 = { name: t, index: { name: n.TIME, type: "bound", values: [e2, o2, false, false] } }, m2 = common.getNaviStorageKey();
      Storage.get(m2), c.search(d2, (e3) => {
        let t2 = i(), { token: n2 } = t2, o3 = a[0], { http: d3 } = utils.getProtocol(o3), c2 = o3.replace(/http:\/\/|https:\/\/|file:\/\/|wss:\/\/|ws:\/\//g, ""), m3 = `${d3}//${c2}/navigator/upload-log-plain`;
        jrequest.requestNormal(m3, { method: "POST", headers: { "Content-Type": "application/json", "x-appkey": s, "x-token": n2 }, body: utils.toJSON({ msg_id: r2, log: utils.toJSON(e3.list) }) });
      });
    };
    return { log: l, error: E, warn: u, fatal: g, info: T, report: y };
  }
  var init = (e) => {
    function t() {
      return l.getCurrentUser({ ignores: [] });
    }
    function n() {
      return l.getVersion();
    }
    let s = Emitter(), o = {}, { upload: i, appkey: r = "", log: a = {}, serverList: d = [] } = e, c = common.checkUploadType(i), m = common.getSessionId(), p = Logger({ ...a, appkey: r, sessionId: m, getCurrentUser: t, getVersion: n, serverList: d });
    r = r.trim(), utils.extend(e, { uploadType: c, logger: p, appkey: r });
    let l = IO(e), E = Web.init({ io: l, emitter: s, logger: p });
    o = E, common.isDesktop() && (s = Emitter(), o = Desktop.init({ appkey: r, io: l, emitter: s, web: E, client: JGChatPCClient, logger: p }));
    let u = { call: () => RTCSignal({ io: l, emitter: s, logger: p }) };
    l.on(SIGNAL_NAME.CMD_STREAM_APPENDED, (e2) => {
      s.emit(EVENT.STREAM_APPENDED, { message: e2 });
    }), l.on(SIGNAL_NAME.CMD_STREAM_COMPLETED, (e2) => {
      let { conversationId: t2, conversationType: n2, messageId: i2 } = e2;
      o.message.getMessagesByIds({ conversationId: t2, conversationType: n2, messageIds: [i2] }).then(({ messages: t3 }) => {
        let n3 = t3[0] || { content: "" };
        s.emit(EVENT.STREAM_COMPLETED, { message: { ...e2, content: n3.content } });
      });
    });
    let g = { ...o.socket, ...o.message, ...o.conversation, ...o.chatroom, ...o.moment, ...s, registerMessage: common.registerMessage, isDesktop: common.isDesktop, install: (e2) => {
      if (!utils.isObject(e2)) return;
      let { name: t2 } = e2, n2 = u[t2] || function() {
        return {};
      }, s2 = n2();
      return s2;
    }, Event: EVENT, ConnectionState: CONNECT_STATE, ConversationType: CONVERATION_TYPE, MessageType: MESSAGE_TYPE, ConversationOrder: CONVERSATION_ORDER, ErrorType, MentionType: MENTION_TYPE, MessageOrder: MESSAGE_ORDER, MentionOrder: MENTION_ORDER, FileType: FILE_TYPE, UndisturbType: UNDISTURB_TYPE, SentState: MESSAGE_SENT_STATE, UnreadTag: UNREAD_TAG, ConversationTagType: CONVERATION_TAG_TYPE, MediaType: MEDIA_TYPE, UserType: USER_TYPE, StreamEvent: STREAM_EVENT, ConversationTopType: CONVERSATION_TOP_TYPE, PlatformType: PLATFORM_TYPE, PushChannel: PUSH_CHANNEL };
    return g;
  };
  var client = { init, Event: EVENT, ConnectionState: CONNECT_STATE, ConversationType: CONVERATION_TYPE, MessageType: MESSAGE_TYPE, ConversationOrder: CONVERSATION_ORDER, ErrorType, MentionType: MENTION_TYPE, MessageOrder: MESSAGE_ORDER, MentionOrder: MENTION_ORDER, FileType: FILE_TYPE, UndisturbType: UNDISTURB_TYPE, SentState: MESSAGE_SENT_STATE, UnreadTag: UNREAD_TAG, ConversationTagType: CONVERATION_TAG_TYPE, MediaType: MEDIA_TYPE, UserType: USER_TYPE, StreamEvent: STREAM_EVENT, ConversationTopType: CONVERSATION_TOP_TYPE, PlatformType: PLATFORM_TYPE, PushChannel: PUSH_CHANNEL, UserStatus: USER_STATUS };
  var index = { ...client };

  // juggleim.js
  globalThis.JuggleIM = index;
})();
