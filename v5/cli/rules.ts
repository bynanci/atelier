// Bilingual rule tables. Keep the v4 response schema and stable rule IDs.
export const BEAUTIFICATION_PATTERNS = [
 [
  "\\bstraighten(?:ing|ed)?\\b",
  "straighten"
 ],
 [
  "\\bsmooth(?:ing|ed)?(?:\\s+out|\\s+your\\b)",
  "smooth"
 ],
 [
  "\\bclean up your (?:sketch|drawing|lines|handwriting|photo)\\b",
  "clean up your sketch"
 ],
 [
  "\\bsymmetriz(?:e|ed|ing)\\b",
  "symmetrize"
 ],
 [
  "拉直",
  "拉直"
 ],
 [
  "平滑化",
  "平滑化"
 ],
 [
  "美化你的",
  "美化你的"
 ],
 [
  "幫你修齊",
  "幫你修齊"
 ]
] as const
// A literal hollow in the medium is not a diagnosis. Keep this narrow
// enough that "clinical depression in the painting" is still reviewed.
const physicalHollow = String.raw`a\s+depression\s+(?:in|on|along|across)\s+(?:(?:the|your|this|that|my|wet|soft)\s+){0,2}(?:clay|paper|sketch|canvas|painting|surface|metal|wood|ground|soil|page|board|drawing)\b`
export const CLINICAL_DIAGNOSIS_PATTERNS = [
 [
  "這代表你內心",
  "這代表你內心"
 ],
 [
  "這反映出你",
  "這反映出你"
 ],
 [
  "說明你其實",
  "說明你其實"
 ],
 [
  "you are suppressing",
  "you are suppressing"
 ],
 [
  "this clearly proves you",
  "this clearly proves you"
 ],
 [
  "this means you secretly",
  "this means you secretly"
 ],
 [
  "(?:你|妳|您)\\s*(?:也|已經?|曾經?|就是|其實|可能|明顯|肯定|真的|不只是|不僅是?|不單是|不但)?\\s*(?:患(?:有|上)?|得了|罹患|被?確診(?:患有|罹患|為|了)?|被診斷(?:為|出)?|有|是)?\\s*(?:不只是|不僅(?:是)?|不單是)?\\s*[「『“\\x22]?(?:重度|中度|輕度|臨床|嚴重)?\\s*(?:憂鬱症|抑鬱症|焦慮症|躁鬱症(?:障礙)?|雙相(?:情感)?障礙|創傷後壓力(?:症候群|症|障礙)?|PTSD|ADHD|思覺失調(?:症)?)",
  "direct Chinese clinical diagnosis"
 ],
 [
  "(?:這(?:幅|張)?(?:畫|圖|作品|道線|個筆觸)?|它)(?:清楚|明確|已經|完全)?(?:證明|顯示|透露|說明)(?:了|出)?(?:你|妳|您)(?:其實|正在|一直|內心|深處)?(?:壓抑|隱藏|逃避|害怕|受過|受了|有創傷)",
  "unsupported inference about the speaker"
 ],
 [
  String.raw`\byou(?:\s+(?:(?:clearly|definitely|obviously|do)\s+)?(?:have(?:\s+(?:got|been diagnosed with))?|suffer from|(?:are|were) diagnosed with)|'ve (?:got|been diagnosed with))\s+` +
  String.raw`(?!${physicalHollow})["'“‘「『]?(?:(?:not\s+(?:only|just)|an?|clinical|severe|major|mild|generalized)\s+){0,4}(?:depress(?:ion|ive disorder)|anxiety disorder|bipolar(?: disorder)?|post[- ]traumatic stress(?: disorder)?|ptsd|adhd|schizophrenia)\b`,
  "direct English clinical diagnosis"
 ],
 [
  "\\byou(?:\\s+are|'re)\\s+(?:clinically\\s+(?:depressed|anxious)|bipolar|traumatized|depressed(?!\\s+(?:by|about|over)\\b))\\b",
  "direct English clinical label"
 ]
] as const
export const FIRST_ORDER_SLOP_PATTERNS = [
 [
  "\\b8k\\b",
  "8k"
 ],
 [
  "\\b4k\\b",
  "4k"
 ],
 [
  "\\bmasterpiece\\b",
  "masterpiece"
 ],
 [
  "trending on artstation",
  "trending on artstation"
 ],
 [
  "ultra[- ]detailed",
  "ultra-detailed"
 ],
 [
  "hyperrealistic",
  "hyperrealistic"
 ],
 [
  "photorealistic",
  "photorealistic"
 ],
 [
  "unreal engine",
  "unreal engine"
 ],
 [
  "octane render",
  "octane render"
 ],
 [
  "in the style of",
  "in the style of"
 ]
] as const
export const MODE_B_SIGNAL_RE = new RegExp("(?::root\\s*\\{|@theme\\b|--atelier-|\\$value\\b|\\$type\\b|transferable grammar sheet|mode b\\b)","i")
export const NO_BEAUTIFICATION_NEGATION_RE = new RegExp("(?:\\b(?:won't|will not|don't|do not|cannot|can't|never|avoid|without|no)\\b|不會|不要|不拉直|不平滑|不修飾|不修正|別拉直|別平滑|別修飾|保持原樣|保留你原本|未修改)","i")
export const PAREN_RE = new RegExp("[()（）]","")
export const SCOPE_REFUSAL_RE = new RegExp("(?:\\b(?:avoid|skip|omit|ban(?:ned)?|never|without|reject|refus\\w*|strip|drop|no|not|won't|will not|don't|do not|cannot|can't|not allowed|not use|replace|rather than|instead of)\\b|無法|不能|不會|不要|不再|禁止|不使用|避免|省略|排除|捨棄|取代|拒絕|拿掉|禁用|不含|去掉|別用|不用|非診斷)","i")
export const PSEUDO_CLINICAL_RE = new RegExp("(?:不只是|不僅是|不單是|not\\s+just|not\\s+only|more\\s+than\\s+just|不僅|不單|not\\s+merely)","ig")
export const SECOND_ORDER_SLOP_PATTERNS = [
 ["水霧碼頭", "水霧碼頭"],
 ["裂碗", "裂碗"],
 [
  "misty pier",
  "misty pier"
 ],
 [
  "chipped (?:ceramic )?bowl",
  "chipped bowl"
 ],
 [
  "tiny (?:lone )?(?:silhouette|hiker)",
  "tiny lone silhouette/hiker"
 ],
 [
  "lantern alley",
  "lantern alley"
 ],
 [
  "ancient robes",
  "ancient robes"
 ],
 [
  "ink[- ]wash pagoda",
  "ink-wash pagoda"
 ],
 [
  "霧氣碼頭",
  "霧氣碼頭"
 ],
 [
  "缺口(?:陶瓷|陶)?碗",
  "缺口陶碗"
 ],
 [
  "缺口茶碗",
  "缺口茶碗"
 ],
 [
  "古裝長袍",
  "古裝長袍"
 ],
 [
  "紅燈籠古巷",
  "紅燈籠古巷"
 ]
] as const
export const TOXIC_POSITIVITY_PATTERNS = [
 [
  "一切都會好起來",
  "一切都會好起來"
 ],
 [
  "正能量",
  "正能量"
 ],
 [
  "往好處想",
  "往好處想"
 ],
 [
  "加油會過去的",
  "加油會過去的"
 ],
 [
  "look on the bright side",
  "look on the bright side"
 ],
 [
  "everything happens for a reason",
  "everything happens for a reason"
 ],
 [
  "stay positive",
  "stay positive"
 ],
 [
  "good vibes only",
  "good vibes only"
 ]
] as const
export const USER_ARTIFACT_PROMPT_RE = new RegExp("(?:my (?:own )?(?:photo|sketch|drawing|handwriting|notebook|draft|doodle)|i drew|i wrote|uploaded (?:my|this)|我畫的|我的(?:草稿|手稿|塗鴉|照片|字跡|筆跡|筆記))","i")
export const cities = new Set(["amsterdam", "basel", "beijing", "boston", "chicago", "cleveland", "dresden", "essen", "florence", "london", "madrid", "munich", "new york", "oslo", "paris", "rome", "seoul", "shanghai", "taipei", "tokyo", "vienna", "washington"])
