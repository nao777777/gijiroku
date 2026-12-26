// 議事録のまとめを作る。生成AIは使わず、実際の発言だけを選び出すため、
// 言っていない内容が混ざらない。すべての項目に元の発言の位置が付く。
'use strict';
(() => {
const FILL = /(?:えーっと|えーと|えっと|えと|えー+|あのー+|うーん+と?|うーんと|んーと?|そのー+|まあー*)[、,\s]*/g;
const clean = t => t.replace(FILL, '').replace(/^(?:はい|あの|その|まあ|じゃあ|では|で)[、,\s]+/, '').replace(/^[、。,\s]+/, '').trim();
const DUE = /((?:本日|今日|明日|明後日|あした|あす|あさって|次回|次の(?:会議|打ち合わせ|ミーティング)|今週|来週|再来週|今月|来月|年内|年明け|月末|週明け|週末|午前|午後)?(?:中|末|の)?(?:\d{1,2}月)?(?:\d{1,2}日)?(?:[月火水木金土日]曜日?)?(?:の)?(?:午前|午後|朝|夕方|\d{1,2}時(?:半|\d{1,2}分)?)?(?:中|末|頃)?)(?:までに|まで|に(?=提出|送|連絡|報告|共有|提示|納品|実施|開催))/g;
// 判定の前に、聞き取りで平仮名になりやすい語をそろえる（表示する文は変えない）
const V = 5;   // まとめの判定の版。上げると、保存済みの議事録も次に開いたとき作り直す
const KANA = [['けってい', '決定'], ['きまり', '決まり'], ['きめまし', '決めまし'], ['きまった', '決まった'], ['かくにん', '確認'], ['けんとう', '検討'], ['れんらく', '連絡'], ['じゅんび', '準備'], ['おくって', '送って'], ['おくり', '送り'], ['つくって', '作って'], ['つくり', '作り'], ['分から', 'わから'], ['分かり', 'わかり'], ['判り', 'わかり'], ['判ら', 'わから'], ['下さい', 'ください'], ['欲しい', 'ほしい'], ['行きましょう', 'いきましょう'], ['行こう', 'いこう'], ['行くこと', 'いくこと'], ['頂け', 'いただけ'], ['良い', 'いい']];
const same = t => KANA.reduce((s, [x, y]) => s.split(x).join(y), t);
const WORK = '確認|対応|作成|準備|連絡|共有|送付|提出|調査|修正|報告|手配|調整|用意|整理|登録|更新|依頼|発注|予約|実施|相談|見積もり?|印刷|設定|説明|案内|集計|記入|入力|変更|参加|訪問|電話|掲載|投稿|募集|購入|注文|支払い?|担当|検討';
// 頼みごと
const ASK = /お願い(?:し(?:ます|たい|て)|いたします|でき|。|$)|て(?:おいて)?(?:ください|もらえ(?:ます|る|ません|れば|たら|ない)|いただけ(?:ます|る|ません|れば|たら|ない)|いただきたい|もらいたい|ほしい|くれ(?:ます|る|ません|ない)?(?:か|$|。))|(?:て|と)(?:お)?いて(?:ね|よ|くだ|もら|ほし|。|$)|(?:て|と)(?:お)?くように|ように(?:してください|お願い)|頼(?:みます|みたい|める|んでも)/;
// 自分たちが行うこと
const WILL = new RegExp(`(?:${WORK})(?:を|は)?(?:し|いたし)(?:ます(?!か)|ておきます|てみます|てきます|とく|ときます|ておく|ようと|ましょう)|(?:${WORK})(?:を)?(?:する|していく)(?:予定|つもり|必要|こと$)|(?:て|で|と)(?:おきます|きます(?!か))|てみます|(?:送|作|(?<!家を|外に|電話に|が|は)出|や|調べ|伝え|直|まとめ|届け|渡し|聞い|書|仕上げ|進め|話し|探|頼|張|貼|配|決めて(?:き|おき))(?:り|し|き|み)?ます(?!か)|お(?:送|渡|伝え|届け)(?:り|し)?します|(?:ないと|なければ|なくては|なきゃ)(?:いけ|なら|だめ|駄目|$|。)|(?:る|う|く|す|つ|ぬ|む|ぶ|ぐ)必要(?:が|は)あ|(?:宿題|タスク|アクション)(?:は|です|として)`);
// 決まったこと
const DEC = /決定(?:いたし|させて|事項|通り|どおり)|決めさせて|(?:決定|確定|採用|承認)(?:と|に)?(?:なり|いたし)|決定(?:し(?:ます|ました|た)|です|と|に|で(?:す|。|$)|。|$)|決ま(?:り|った)|決め(?:ました|た(?:。|$))|確定(?!申告)|承認|合意|了承(?!くだ)|可決|採用|見送(?:る|り)|(?:中止|延期|廃止|継続)(?:し|に|と|です|で(?:す|。|$)|。|$)|ことに(?:し(?:ます|ました|よう|たい|た)|なりました|なった|しましょう)|(?:に|で)(?:いき(?:ましょう|ます|たい)|いこう|しましょう|しよう|します|決め)|(?:進めましょう|実施しましょう)|(?:で|を)進め(?:ます|て(?:いき|くだ|もら))|(?:と|って)いうことで(?:す|お願い|いき|進め|いい|よろし|。|$|ね|、)|とします(?:ね|。|$)|結論(?:は|として)/;
// 提案への同意（「それでお願いします」など）は、頼みごとではなく決定として扱う
const YES = /(?:それ|これ|(?:その|この)(?:形|方向|内容|案|日程|金額|条件|予定))で(?:.{0,2})(?:お願いし|いき|いこう|進め|決ま|確定|大丈夫です|問題ない(?:です|と))|(?:と|って)いうことでお願い/;
// 予定や変更を言い切った文も決定として扱う（「までに」が付く作業は除く）
const WHEN = '(?:[0-9０-９一二三四五六七八九十]+(?:日|時半?|月|分)|曜日?|来週|来月|来年|今月|今週|明日|次回|年度|午前|午後|秋|春|夏|冬)';
const PLAN = new RegExp(`${WHEN}(?:に|から|で|は)?.{0,14}(?:開催|実施|開始|終了|発売|公開|リリース|オープン|スタート|再開|休業|お休みに|集合)(?:に|と)?(?:し|いたし|なり)(?:ます(?!か)|ましょう)|${WHEN}(?:の.{1,4})?(?:に|から)(?!なり).{0,8}(?:行います|行いましょう|始めます|始めましょう|集まります|集まりましょう)|(?:来月|来週|来年|今月|明日|次回|月|年度|日)から.{2,24}(?:(?<!てい|でい|なり|増え|減り|降り|ござい|来|き|あり|思い|違い|出)ます|ましょう|する|していく)(?:ね|よ)?。?$|(?:日|時|円|案|方向|方針|これ|それ)で(?:行きます|行きましょう|行こう)|(?:に|へ)(?:変更|設定|統一|固定|限定|一本化)(?:し|いたし)(?:ます(?!か)|ましょう)|に変え(?:ます(?!か)|ましょう)|(?:延ば|増や|減ら|短く|長く|なく)し(?:ます(?!か)|ましょう)|(?:上げ|下げ|やめ|取りやめ)(?:ます(?!か)|ましょう)|(?:方針|方向)(?:です|で(?:す|いき|進め|。|$)|とします)|(?:結果|結局|最終的に).{1,24}に(?:なりました|なった|決め)|今月で終了|(?:日|時|月|曜日?)(?:に|まで)(?:いたし|延長(?:し|いたし))(?:ます|ましょう)|とさせていただきます|に絞り(?:ました|ます|ましょう)|(?:発売日|開催日|公開日|開始日|実施日|納期|期日|定員|集合時間|開始時間|開催場所|会場|場所|担当|名称|次回の.{1,6})は.{1,20}(?:です|になります|になりました)(?:ね|よ)?。?$`);
// 決まっていないこと
const OPEN = /間に合うか|か(?:どうか)?(?:は|を|も)?(?:検討|相談|議論|話し合|考え)(?:し|い|ま|て)|持ち帰|保留|未定|未確定|ペンディング|(?:次回|後日|改めて|あらためて|引き続き|もう少し|もうちょっと|一度|一旦|いったん).{0,14}(?:検討|議論|相談|決め|考え|確認(?:が|し(?:たい|ない)))|検討(?:が必要|中|課題|事項|し(?:たい|ないと)|させて|の余地)|(?:課題|問題|懸念|ネック)(?:は|が(?!な)|です|として|に(?:な|は)|点)|心配(?!な(?:い|く|さ)|(?:いり|あり)ま|は(?:な|いら))|不安|気にな(?:る|って|ります)|わから(?:ない|ず|ん|ません)|わか(?:りません|んない)|判断(?:でき|がつか|に迷)|迷(?:って|い(?:ます|どころ))|(?:確認|相談|調整|検討|議論)(?:が|は)必要|要(?:確認|検討|相談)|相談して(?:から|決め)|確認しないと|意見が(?:分か|割)れ|後日(?:連絡|決)|難しいかも|どう(?:する(?:か|の)|しましょう|します(?:か|$)|しよう)|(?:誰|どこ|どちら|いつ|いくら|どれ|どの).{0,14}(?:しょうか|ますか|ですか|んですかね|のか)(?:ね)?[。？?]?$/;
const NEG = /決ま(?:って|り)(?:い)?(?:ない|ません)|決め(?:て(?:い)?(?:ない|ません)|られ(?:ない|ません)|かね)|(?:決定|確定)(?:では|じゃ|し(?:て(?:い)?)?(?:ない|ません))|未確定/;
const PAST = /(?:ました|でした|ていた|てくれた|てくれました)(?:ね|よ)?[。]?$/;
const POLITE = /(?:ご注意|ご了承|ご覧|ご安心|気をつけて|お待ち|お聞き|お座り|お集まり|お入り)ください|^(?:.{0,8})よろしくお願い|^(?:よろしく|どうぞ|お疲れ|おつかれ|ありがとう)/;

// くだけた話し方。上の決まりで選べなかった文だけに使う
const C_OPEN = /まだ.{0,8}(?:確認|連絡|相談|調整)(?:でき|し)て(?:い)?(?:ない|ません)|(?:かな|かなあ|のか)(?:ね|と)?[。？?]?$|決まら(?:ない|ん)|(?:怖い|こわい|悩む|悩み|迷う|困る|困った)(?:ね|な|よ|よね|んだよね|です)*。?$|話し合(?:わないと|う必要|いが必要)|(?:返事|連絡|回答|返信|報告)(?:が|は|も)?(?:まだ)?(?:来|き|届い|もらえ|ない)(?:て)?(?:い)?(?:ない|ません|なく)|(?:どう(?:する|しよ)|(?:誰|いつ|どこ|どれ|どっち|いくら|何時|何人).{0,10}(?:する|やる|だっけ|かな|だろう|がいい))(?:う|か|の|かな|ね|よ)*[。？?]?$|(?:まだ|ちょっと|いまいち|はっきり).{0,8}(?:読めない|見えない|微妙|難しい|厳しい)|どうか(?:は|が)?微妙|考えさせて|(?:また|今度|次|来週|来月|後で|あとで).{0,8}(?:決めよう|話そう|話し合|考えよう|相談しよう|決める)|(?:は|が)まだ(?:です|だ|なんだ)?(?:よ|ね|けど|よね)*。?$|(?:高い|足りない|間に合わない|厳しい|難しい|危ない|無理)(?:かも|んじゃない)|相談(?:だ|です|しよう|しないと)|どうかな|(?:どっち|どちら)(?:が|に|でも)/;
const C_ASK = /(?:て|で)(?:もらって|もらっても|いただいて|くれて)(?:も)?いい|(?:さん|くん|君|ちゃん)に(?:お願い|頼|やって|任せ)|(?:誰か|だれか).{1,14}(?:て|で)(?:ね|よ|。|$)|(?:と|ど)いて(?:ね|よ|くれ|。|$)|(?:よろしく|頼む|頼んだ|頼むね)(?:ね|よ|な|です)*。?$|(?:さん|くん|君|ちゃん|部長|課長|先生).{0,4}(?:担当|に任せ|が担当|の担当)|担当(?:は|が).{1,10}(?:さん|くん|君|で|です)|(?:送っ|やっ|出し|作っ|書い|持ってき|調べ|聞い|買っ|教え|見|直し|準備し|用意し|確認し|連絡し|電話し|予約し|まとめ|届け|渡し|決め|考え|(?:て|で)き)(?:て|と(?:い)?て)(?:ね|よ|くれ|な)*。?$/;
const C_WILL = /(?:て|で)みる(?:ね|よ|わ|から)*。?$|(?:とく|ておく|てくる|ときます)(?:ね|よ|わ|から|な)*。?$|(?:俺|僕|私|わたし|自分|こっち|うち)(?:が|は|で)?.{0,16}(?:やる|する|行く|出す|作る|送る|書く|持ってく|買う|調べる|聞く)(?:ね|よ|わ|から)*。?$|(?:しないと|やらないと|なきゃ|なくちゃ)(?:ね|な|いけない|だめ)*。?$/;
const C_DEC = /そういうことで(?:。|$|ね|よ|お願い)|(?:で|に)いい(?:と思|んじゃない|です|よ|ね)|(?:時間|時刻)は.{0,8}時.{0,4}(?:です|だよ|ね)|(?:案|それ|これ|方|ほう|曜日|[0-9０-９]日|時|円|個|人|場所|予定)(?:で|に)(?:いい(?:よ|ね|です|と思|んじゃ)|OK|オッケー|オーケー|大丈夫|する|しとこ|お願い|。?$)|(?:って|と(?:い)?う)ことで(?:。|$|ね|よ|いい)|(?:は|も)(?:やめ(?:とこう|ておこう|よう|ます|る)|なし(?:で|に|です|だ)|あり(?:で|です))|(?:やめ(?:とこう|ておこう)|そうしよう|これに(?:しよ|する)|それに(?:しよ|する)|(?:に|と)する(?:ね|よ|から)*。?$)|(?:会費|参加費|料金|値段|価格|予算|締め切り|締切|期限|日程|日時|開始|集合|場所|会場|担当)は.{1,18}(?:です|だよ|だね|になります|ね)(?:ね|よ)*。?$/;

// 文の終わりの形（です・ます等）で区切る。高精度モデルは「。」をほとんど付けないため
const TAIL = /(?:(?:です|(?<!ます|ま)ます|ました|ません(?:でした)?|でした|でしょう|ましょう|ください|下さい)(?!ます)(?:よね|かね|ね|よ(?!ろし)|か(?!くにん)|な)?|ておくように|(?:んだよね|だよね|だよ(?!う)|かったね|よね|かな|だね|ようか|いこうか|しよう|いこう|やろう))(?=$|[\u4e00-\u9fff\u30a0-\u30ffA-Za-z0-9０-９]|(?!が|けど|けれど|から|ので|のに|の|し|と|って|っけ|た|ん|よ(?!ろし)|ね|か|な|も|ら|れ|ま[すせし]|は|に|を|[、。？！?!,\s」]))(?!時|際|場合|方|前|後|限|中|件)/g;
const punct = t => ends(t).replace(/。[。、]+/g, '。');
const ends = t => t.replace(TAIL, (m, i) => i + m.length >= t.length ? (/[。？！?!]$/.test(m) ? m : m + '。') : i < 2 ? m : m + '。').replace(/([ねよなうるたすいわかくて])(?=じゃあ|それじゃ|それから|ところで)/g, '$1。').replace(/([^。、]{4}(?:する|だよね|よね|よ|ね|とく|といて|くれ|かな|かも|だ|よう|ない))、/g, '$1。');
const HALF = /(?:は|が|を|に|で|と|も|の|て|から|ので|けど|まで|、|[\u4e00-\u9fff\u30a0-\u30ffA-Za-z0-9])$/;   // 文の途中で切れた形
const STOP = new Set('こと もの ため よう これ それ あれ どれ ここ そこ ところ ほう 感じ 今回 今日 本日 明日 皆さん 自分 我々 私 僕 場合 部分 一応 多分 本当 全部 最初 最後 今 前 後 中 上 下 方 人 時 年 月 日 回 件 点 的 性 次 何 誰 思 言 見 出 来 行 確認 お願い 必要 可能 問題 話 形 気 分 以上 以下 予定 十分 十分注意 注意 影響'.split(' '));

function sentences(segs) {
  const out = [];
  // 息継ぎで分かれただけの発言は、つないで一文として読む
  const joined = [];
  segs.forEach((s, i) => { const l = joined.at(-1), text = punct(s.text); if (l && l.sp === s.sp && s.a - l.b < .7 && !/[。？！?!]$/.test(l.text) && HALF.test(l.text) && l.text.length < 80) { l.text += text; l.b = s.b; l.star ||= s.star; } else joined.push({ i, sp: s.sp, star: s.star, b: s.b, text }); });
  joined.forEach(s => { const i = s.i; for (const t of s.text.match(/[^。！？!?]+[。！？!?]*/g) || []) { const c = clean(t); if (c.replace(/[、。！？!?\s]/g, '').length >= 4) out.push({ i, t: c, full: t.trim(), sp: s.sp, star: s.star }); } });
  return out;
}
// 漢字・カタカナ・英数の連なりを、話題を表す語として数える
const words = t => (t.match(/[\u4e00-\u9fff々]{2,8}|[\u30a0-\u30ff]{3,}|[A-Za-z][A-Za-z0-9.+-]{1,}/g) || []).filter(w => !STOP.has(w));

function keywords(sents, n = 8) {
  const f = new Map(); for (const s of sents) for (const w of new Set(words(s.t))) f.set(w, (f.get(w) || 0) + 1);
  return [...f].filter(([, c]) => c > 1 || sents.length < 12).sort((a, b) => b[1] * Math.sqrt(b[0].length) - a[1] * Math.sqrt(a[0].length)).slice(0, n).map(x => x[0]);
}
function due(t) { let best = ''; for (const m of t.matchAll(DUE)) if (m[1] && m[1].length > best.length) best = m[1]; return best.replace(/^の|の$/g, ''); }
function owner(t, sp, names) {
  const m = t.match(/([\u4e00-\u9fff々\u30a0-\u30ffA-Za-z]{1,8})(?:さん|くん|様|部長|課長|先生)(?=[、,\s]|が|に|は|の(?:方|ほう)|お願い|[来今明次]|\d)/);
  if (m) return m[0].replace(/^(?:今日|本日|明日|明後日|今週|来週|再来週|今月|来月|月末|今回|次回|担当)(?=.{2})/, '');
  return WILL.test(t) && !ASK.test(t) && names[sp] ? names[sp] : '';
}

/* 前後の流れを読んで、分かれた発言を1件にまとめる。言葉は変えず「提案 → 同意」のように並べる */
const PROP = /(?:いかが(?:でしょう|です)|どう(?:でしょう|ですか|かな|です(?:か)?ね|だろう)|(?:に|と|て|で|を)?(?:し|行き|いき|やり|変え|始め|やめ|増やし|減らし|頼み|使い|送り)ませんか|(?:が|で|に|は|も)?(?:いい|よい|よさそう|良さそう)(?:と思い|と思う|んじゃない|のでは|かな|かと|です)|ほうがいい|たいと(?:思い|考え)|(?:を|に|と)(?:提案|推し)|(?:案|予定|方向)(?:です|で(?:考え|検討|進めたい))|(?:で|に)(?:よろしい|いい|大丈夫|問題ない)(?:です|でしょう)(?:か|ね)|にします[?？]|(?:ない|ません)[?？])/;
// 「天気がいいですね」のような感想は提案と見なさない
const PROPOSE = { test: t => PROP.test(t) && !(/(?:が|は|も)(?:いい|よい|良い)(?:です|な|なあ|かな)?(?:ね|よね|よ)?。?$/.test(t) && !/案|方|ほう|日|時|曜|月/.test(t)) };
const NO = /(?:難しい|厳しい|無理|反対|(?:でき|出来)(?:ない|ません|かね)|やめた(?:ほう|方))/;   // 提案への反対
const AGREE = /^(?:(?:そう|いい|よい|良い|賛成|同意|異議(?:なし|は?ありません|ない)|OK|オッケー|オーケー|了解|問題(?:ない|ありません|なし)|大丈夫|それ(?:で|が|は)(?:いい|お願い|いき|行き|大丈夫|問題|OK|進め|よろし)|そ(?:う|れに)し(?:ましょう|よう|ます)|私も(?:それ|賛成|いい|同じ)|承知|わかりました|分かりました|構いません|結構です|よろしいと).{0,24}|.{0,10}(?:賛成(?:です|だ|します)|異議なし|異議ありません|それで(?:いき|行き|お願い|進め|決まり).{0,12}|その(?:方向|案|形|内容|日程|日)で.{0,14}))$/;
const REFUSE = /(?:難し|厳し|無理|反対|できな|できませ|困り|やめ(?:た|よ|ま)|違い(?:ます)?|でき(?:かね)|(?:よく|良く)ない|けど|ですが|心配|不安|もう少し)/;
// 中身が前の発言にある言い方（「それでお願いします」「この件は確定ですね」など）
const VAGUE = /^(?:(?:では|じゃあ?|それでは|よし|はい|うん|ええ)[、\s]*)*(?:(?:出し|送り|渡し|進め)ます|それ|これ|その|この|そう(?:し|いう)|そういう|以上|決まり|決定|OK|オッケー|了解|承知|わかりました|分かりました|やって|やります|対応し|了承)/;
const ACCEPT = /^(?:(?:はい|うん|ええ|了解(?:です|しました)?|承知(?:しました|いたしました)|わかりました|分かりました|わかった|OK(?:です)?|オッケー)[、。\s]*)+/;
const topic = t => (t.match(/^(?:(?:では|じゃあ|それで|あと|次に|次は|そして|やっぱり|ちなみに|すみません|ごめん(?:なさい)?|訂正です(?:が)?)[、\s]*)?([^、。はがを]{2,14}?)(?:は|に(?:ついて|関して)は?|の件は?)(?!い|ず)/) || [])[1]?.replace(/^(?:今回の|次回の|その|この)/, '');
const ASKED = /(?:どこ|いつ|誰|だれ|いくら|どれ|どっち|どちら|何(?:時|人|日|円|個|曜日)|どう).{0,16}(?:か|かな|かね|の|う|っけ|する|いい)(?:ね)?[。？?]*$/;
function link(S, note, L, names) {
  const { decisions: D, todos: T, open: O } = L, at = new Map(), idx = new Map();
  for (const k of ['decisions', 'todos', 'open']) for (const x of L[k]) at.set(x.s, [k, x]);
  S.forEach((s, i) => idx.set(s, i));
  const drop = x => { for (const l of [D, T, O]) { const i = l.indexOf(x); if (i >= 0) l.splice(i, 1); } at.delete(x.s); }, near = (i, j) => note.segs[S[j].i].a - note.segs[S[i].i].b < 25;
  const add = (list, x) => { list.push(x); at.set(x.s, [list === D ? 'decisions' : 'todos', x]); };
  const join = (i, j) => S[i].t.replace(/[。\s]+$/, '') + ' → ' + S[j].t, gone = new Set(), body = t => same(t).replace(ACCEPT, '');
  for (let j = 1; j < S.length; j++) {
    const t = same(S[j].t), [kj, xj] = at.get(S[j]) || [], q = /[?？]$|(?:でしょうか|ますか|ですか)(?:ね)?。?$/.test(t);
    // 依頼 → 引き受け: 引き受けた人を担当にする
    const pi = gone.has(j - 1) && j > 1 && S[j - 1].sp === S[j].sp && VAGUE.test(body(S[j].t).replace(/^.{0,8}(?:まで|中)(?:に)?/, '') || 'それ') ? j - 2 : j - 1, late = pi === j - 2, [kp, xp] = at.get(S[pi]) || [];
    if (kp === 'todos' && ASK.test(same(S[pi].t)) && near(pi, j) && !q && !REFUSE.test(t) && S[j].t.length < 34 && (/^(?:はい|了解|承知|わかりました|わかった|分かりました|OK|オッケー)/.test(S[j].full) || ACCEPT.test(t) || (late && kj === 'todos')) && kj !== 'decisions' && !/て(?:ください|もらえ|ほしい)/.test(t)) {
      if (!xp.who && names[S[j].sp] && S[j].sp !== S[pi].sp) xp.who = names[S[j].sp]; if (!xp.due) xp.due = due(t);
      const mine = late || VAGUE.test(body(S[j].t)) || (kj === 'todos' && body(S[j].t).length < 14); if (mine || !kj) { if (kj) drop(xj); if (kj || due(t)) xp.text = join(pi, j); gone.add(j); } continue;
    }
    // 提案や質問 → 同意・決定
    const agree = AGREE.test(t) && !REFUSE.test(t) && !q, vague = kj === 'decisions' && VAGUE.test(t) && !(topic(t) && !/件|方向|内容|案|形/.test(topic(t))) && !/[0-9０-９]/.test(t);
    // 提案 → 反対や持ち帰り: 決まらなかった話として、提案と並べて残す
    if (kj === 'open' && kp !== 'decisions' && kp !== 'todos' && kp !== 'open' && S[j].sp !== S[pi].sp && near(pi, j) && !topic(t) && PROPOSE.test(same(S[pi].t))) { xj.text = join(pi, j); xj.at = note.segs[S[pi].i].a; gone.add(pi); continue; }
    if (!kj && NO.test(t) && !kp && S[j].sp !== S[pi].sp && near(pi, j) && !gone.has(pi) && PROPOSE.test(same(S[pi].t))) { const x = { id: Math.random().toString(36).slice(2, 9), text: join(pi, j), at: note.segs[S[pi].i].a, s: S[pi] }; O.push(x); at.set(S[pi], ['open', x]); gone.add(pi); gone.add(j); continue; }
    // 「誰がやりますか」→「私がやります」
    if (kj === 'todos' && kp !== 'todos' && kp !== 'decisions' && near(pi, j) && !gone.has(pi) && /誰|だれ|どなた/.test(same(S[pi].t)) && ASKED.test(same(S[pi].t))) { xj.text = join(pi, j); xj.at = note.segs[S[pi].i].a; if (kp) drop(xp); gone.add(pi); gone.add(j); continue; }
    if (!agree && !vague && !(kj === 'decisions')) continue;
    let hit = -1;
    for (let i = j - 1, n = 0; i >= 0 && n < 4 && near(i, j); i--, n++) {
      if (gone.has(i)) continue; const u = same(S[i].t), k = at.get(S[i])?.[0]; if (AGREE.test(u) && !PROPOSE.test(u)) continue; if (u.length < 7) continue;
      if (REFUSE.test(u) && k !== 'decisions' && !PROPOSE.test(u)) break;
      if ((agree || vague) && k !== 'todos' && (PROPOSE.test(u) || (vague && (k === 'decisions' || words(S[i].t).length)))) { hit = i; break; }
      if (!agree && !vague && ASKED.test(u) && k !== 'todos' && !(topic(u) && topic(t) && topic(u) !== topic(t))) { hit = i; break; }
      if (k === 'todos' || agree) break;
    }
    if (hit < 0) { if (agree && [j - 1, j - 2].some(i => gone.has(i)) && !/[0-9０-９]/.test(t)) { if (kj === 'decisions') drop(xj); gone.add(j); } continue; }   // 続けての同意は重ねて載せない
    const [kh, xh] = at.get(S[hit]) || [], text = kh === 'decisions' && xh.text.includes(' → ') ? xh.text : join(hit, j);
    if (kh === 'decisions' && !vague) { if (agree && kj === 'decisions' && !/[0-9０-９]/.test(t)) { drop(xj); gone.add(j); } continue; }                       // すでに決まった話への相づち
    if (kj) drop(xj); if (kh) drop(xh); add(D, { ...(xh || xj || { id: Math.random().toString(36).slice(2, 9) }), s: S[hit], text, at: note.segs[S[hit].i].a }); gone.add(j);
  }
  // あとで決まった保留と、あとで変わった決定は、最後の形にまとめる
  for (const l of [O, D]) for (const x of [...l]) {
    const a = topic(same(x.s.t)), i = idx.get(x.s); if (!a || !words(a).length) continue;
    const y = D.find(d => d !== x && idx.get(d.s) > i && topic(same(d.s.t)) === a && (l === O || /変更|やっぱり|訂正|変え|延期|改め/.test(d.text))); if (!y) continue;
    drop(x); y.text = x.text.replace(/[。\s]+$/, '') + ' → ' + y.text; y.at = x.at;
  }
  for (const l of [D, T, O]) l.sort((a, b) => a.at - b.at || idx.get(a.s) - idx.get(b.s)); return gone;
}

function build(note) {
  const S = sentences(note.segs || []), names = note.names || {}, used = new Set(), pick = (s, x) => { used.add(s); return { id: Math.random().toString(36).slice(2, 9), text: s.t, at: note.segs[s.i].a, s, ...x }; };
  const decisions = [], todos = [], open = [];
  for (const s of S) {
    if (s.t.length < 6) continue;
    const t = same(s.t), q = /[?？]$|(?:でしょうか|ますか|ですか)(?:ね)?。?$/.test(t), when = due(t), past = PAST.test(t);
    const task = () => todos.push(pick(s, { who: owner(t, s.sp, names), due: when, done: false }));
    if (POLITE.test(t) && !when) continue;
    if (NEG.test(t)) open.push(pick(s));
    else if (YES.test(t) || (/(?:時|日|円|曜日?|人|個|案)(?:から)?でお願いし/.test(t) && !/までに/.test(t))) decisions.push(pick(s));
    else if (/持ち帰|保留|未定|(?:検討|考え)させて/.test(t)) open.push(pick(s));
    else if (ASK.test(t) && !past && t.length > 7) task();
    else if (OPEN.test(t) && !(past && !/課題|問題|懸念/.test(t))) open.push(pick(s));
    else if (/ことに|ということで|結論/.test(t) && DEC.test(t) && !q) decisions.push(pick(s));
    else if (!q && !/までに(?!限)/.test(t) && !/(?:私|僕|俺|自分)(?:が|の(?:方|ほう)|で)/.test(t) && PLAN.test(t)) decisions.push(pick(s));
    else if (!q && !past && (WILL.test(t) || (when && /までに.*(?:ます|る|こと)(?:ね|よ)?。?$/.test(t)))) task();
    else if (DEC.test(t) && !/[?？]$|(?:でしょうか|ますか|ですか)。?$/.test(t)) decisions.push(pick(s));
    else if (past || /(?:だった|かった|ていた|てた)(?:ね|よ|な|よね)*。?$/.test(t)) continue;
    else if (C_OPEN.test(t)) open.push(pick(s));
    else if (!q && (C_ASK.test(t) || C_WILL.test(t))) task();
    else if (C_DEC.test(t)) decisions.push(pick(s));
  }
  for (const i of link(S, note, { decisions, todos, open }, names)) used.add(S[i]);
  for (const x of [...decisions, ...todos, ...open]) { used.add(x.s); delete x.s; }
  // 要点: 話題語を多く含み、ほかの発言ともつながりの強い文を、重複を避けて選ぶ
  const df = new Map(), W = S.map(s => new Set(words(s.t)));
  for (const w of W) for (const x of w) df.set(x, (df.get(x) || 0) + 1);
  const score = S.map((s, i) => { let v = 0; for (const x of W[i]) v += Math.log(1 + df.get(x)); return (v / Math.sqrt(3 + s.t.length / 12)) * (s.star ? 3 : 1) * (/\d/.test(s.t) ? 1.15 : 1) * (s.t.length < 12 ? .4 : 1) + (s.star ? 5 : 0); });
  const max = Math.max(3, Math.min(S.length > 400 ? 20 : 10, Math.round(S.length / 8))), got = [];
  for (const i of S.map((_, i) => i).sort((a, b) => score[b] - score[a])) {
    if (got.length >= max || score[i] <= 0) break;
    if (used.has(S[i]) && !S[i].star) continue;
    if (got.some(j => { let c = 0; for (const x of W[i]) if (W[j].has(x)) c++; return c / Math.max(1, Math.min(W[i].size, W[j].size)) > .7; })) continue;
    got.push(i);
  }
  // 30分を超える録音は、時間ごとの話題も出す
  const end = note.segs?.at(-1)?.b || 0, flow = [];
  if (end > 1800) {
    const step = end > 10800 ? 1200 : 600, G = [];
    S.forEach((s, i) => { (G[note.segs[s.i].a / step | 0] ??= []).push(i); });
    const inG = new Map(); G.forEach(g => { for (const w of new Set(g.flatMap(i => [...W[i]]))) inG.set(w, (inG.get(w) || 0) + 1); });
    const total = G.filter(Boolean).length;
    G.forEach((g, k) => { const f = new Map(); for (const i of g) for (const w of W[i]) f.set(w, (f.get(w) || 0) + 1);
      const ws = [...f].map(([w, c]) => [w, c * Math.log(1 + total / inG.get(w)) * Math.sqrt(w.length)]).sort((a, b) => b[1] - a[1]).slice(0, 4).map(x => x[0]);
      const top = g.reduce((a, i) => score[i] > score[a] ? i : a, g[0]); flow.push({ at: k * step, words: ws, text: S[top].t, to: note.segs[S[top].i].a }); });
  }
  return { v: V, flow, points: got.sort((a, b) => a - b).map(i => pick(S[i], { star: !!S[i].star })).map(({ s, ...x }) => x), decisions, todos, open, words: keywords(S) };
}

const JA = /[\u3040-\u30ff\u3400-\u9fff\uff00-\uffef、。]/;
const tidy = t => { t = t.replace(/\s+/g, ' ').trim(); return t.replace(/ /g, (x, i) => JA.test(t[i - 1] || '') || JA.test(t[i + 1] || '') ? '' : ' '); };

// 話者の切り替わりで発言を分け、それぞれに話者を付ける
function assign(segs, turns) {
  const order = new Map(), num = s => { if (!order.has(s)) order.set(s, order.size); return order.get(s); };
  const who = t => { let best = null, d = 1.5; for (const u of turns) { const x = t < u.a ? u.a - t : t > u.b ? t - u.b : 0; if (x < d || (x === 0 && d === 0 && u.b - u.a < best.b - best.a)) { d = x; best = u; } } return best ? best.s : null; };
  const out = [];
  for (const g of segs) {
    const mid = who((g.a + g.b) / 2);
    if (g.edited || !g.toks?.length) { out.push({ ...g, sp: mid == null ? null : num(mid) }); continue; }
    let runs = [];
    for (const k of g.toks) { const s = who(k[1] + .05), l = runs[runs.length - 1]; if (l && (s == null || l.s === s)) l.k.push(k); else runs.push({ s, k: [k] }); }
    const len = r => r.k.reduce((n, k) => n + k[0].trim().length, 0);
    for (let i = 0; i < runs.length && runs.length > 1;) if (len(runs[i]) < 5) { const j = i ? i - 1 : 1; if (i) runs[j].k.push(...runs[i].k); else runs[j].k.unshift(...runs[i].k); runs.splice(i, 1); } else i++;
    runs = runs.reduce((a, r) => { const l = a[a.length - 1]; if (l && l.s === r.s) l.k.push(...r.k); else a.push(r); return a; }, []);
    // 切れ目を、近くの句読点や息継ぎに合わせる（単語の途中で分けない）
    for (let i = 1; i < runs.length; i++) {
      const A = runs[i - 1].k, B = runs[i].k, z = [...A, ...B], c = A.length; let to = c, best = -1;
      for (let j = Math.max(1, c - 5); j <= Math.min(z.length - 1, c + 5); j++) { const gap = z[j][1] - z[j - 1][1], v = (/[。？?！!]\s*$/.test(z[j - 1][0]) ? 3 : /^\s/.test(z[j][0]) || /[、\s]$/.test(z[j - 1][0]) ? 1.5 : 0) + Math.min(2, gap * 2) - Math.abs(j - c) * .25; if (v > best) { best = v; to = j; } }
      runs[i - 1].k = z.slice(0, to); runs[i].k = z.slice(to);
    }
    if (runs.length === 1) { const s = runs[0].s ?? mid; out.push({ ...g, sp: s == null ? null : num(s) }); continue; }
    runs.forEach((r, i) => { const text = punct(tidy(r.k.map(k => k[0]).join('')).replace(/^[、。」\s]+/, '')); if (text) out.push({ ...g, id: i ? g.id + '.' + i : g.id, a: i ? r.k[0][1] : g.a, b: i < runs.length - 1 ? runs[i + 1].k[0][1] : g.b, text, raw: text, toks: r.k, sp: r.s == null ? null : num(r.s) }); });
  }
  return { segs: out, count: order.size };
}

// 区切りごとに見つかった声を全体で見比べ、同じ人をまとめる。
// voices: [{ v: 声の特徴, d: 話した秒数 }] → それぞれの話者番号
const NEAR = .5, dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
function merge(voices, count) {
  const big = voices.map((x, i) => i).filter(i => voices[i].v && voices[i].d >= 2.5), base = big.length ? big : voices.map((x, i) => i).filter(i => voices[i].v);
  const G = base.map(i => ({ ids: [i], sum: voices[i].v.map(a => a * Math.min(voices[i].d, 20)) })), unit = g => { const n = Math.hypot(...g.sum); return g.sum.map(a => a / n); };
  for (const g of G) g.u = unit(g);
  const sim = G.map(g => new Map(G.map(h => [h, g === h ? -2 : dot(g.u, h.u)]))), S = new Map(G.map((g, i) => [g, sim[i]]));
  while (G.length > 1) {
    let best = -2, a = 0, b = 0;
    for (let i = 0; i < G.length; i++) { const row = S.get(G[i]); for (let j = i + 1; j < G.length; j++) { const s = row.get(G[j]); if (s > best) { best = s; a = i; b = j; } } }
    if (count ? G.length <= count : best < NEAR) break;
    G[a].ids.push(...G[b].ids); G[a].sum = G[a].sum.map((x, k) => x + G[b].sum[k]); G[a].u = unit(G[a]); G.splice(b, 1); for (const g of G) if (g !== G[a]) { const s = dot(g.u, G[a].u); S.get(g).set(G[a], s); S.get(G[a]).set(g, s); }
  }
  const out = voices.map(() => null); G.forEach((g, k) => { for (const i of g.ids) out[i] = k; });
  voices.forEach((x, i) => { if (out[i] == null && x.v && G.length) out[i] = G.reduce((a, g, k) => dot(g.u, x.v) > dot(G[a].u, x.v) ? k : a, 0); });
  return out;
}

// 正しい形がすでに入っている箇所は、二重に直さない（「機械」→「機械学習」など）
// ひらがなのまま残りやすい仕事の言葉を漢字にする。ほかの意味に取れる言葉は入れない
const PLAIN = 'かくにん=確認 れんらく=連絡 じゅんび=準備 しりょう=資料 けいやく=契約 みつもり=見積もり しゃしん=写真 べんとう=弁当 ちゅうもん=注文 ちゅう文=注文 じっし=実施 かいさい=開催 さくせい=作成 へんこう=変更 ついか=追加 ていしゅつ=提出 せいきゅうしょ=請求書 りょうしゅうしょ=領収書 すけじゅーる=スケジュール ようぼう=要望 しめきり=締め切り らいしゅう=来週 らいげつ=来月 こんしゅう=今週 あんけーと=アンケート すず木=鈴木 す木さん=鈴木さん さ藤さん=佐藤さん 佐とう=佐藤 高はし=高橋 たか橋=高橋 わた辺=渡辺 おくって=送って おくり=送り わたしの=私の わたしが=私が わたしは=私は'.split(' ').map(x => x.split('='));
const plain = t => /[ぁ-ん]{3}|[ぁ-ん][木藤橋辺文]|佐と|高は/.test(t) ? PLAIN.reduce((s, [a, b]) => s.replace(new RegExp(/^おく/.test(a) ? `(?<=[をでに、。]|^)${a}` : a, 'g'), b), t) : t;
const applyWords = (t, dict) => dict.reduce((s, d) => { if (!d.from || d.from === d.to) return s; const fix = x => x.split(d.from).join(d.to); return d.to.includes(d.from) ? s.split(d.to).map(fix).join(d.to) : fix(s); }, plain(t));
// 直した部分だけを取り出す（「機会」→「機械」など）。広すぎる変更は覚えない
function learn(a, b) {
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0; while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  const K = /[\u4e00-\u9fff々\u30a0-\u30ffA-Za-z0-9]/;
  while (i > 0 && K.test(a[i - 1]) && a.length - i - j < 12) i--;
  while (j > 0 && K.test(a[a.length - j]) && a.length - i - j < 12) j--;
  if (a.length - i - j < 2) { if (j > 0 && !/[。、]/.test(a[a.length - j])) j--; else if (i > 0) i--; }
  const from = a.slice(i, a.length - j), to = b.slice(i, b.length - j);
  return from.length >= 2 && from.length <= 16 && to && to.length <= 20 && !/[。、]/.test(from + to) ? { from, to } : null;
}
const api = { V, build, punct, assign, merge, applyWords, learn, clean, due };
if (typeof module === 'object') module.exports = api; else self.Minutes = api;
})();
