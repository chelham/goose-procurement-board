// Auto-extracted Goose-only (HM / IG) catalog seed from 发货计划.xlsm
// STRICTLY ZERO price/cost/amount fields.

export const GOOSE_SHOPS = [
  { id: 'giga', name: 'Giga (和睦)', mskuField: 'gigaMsku' },
  { id: 'ingozen', name: 'InGozen (积家)', mskuField: 'ingozenMsku' },
];

export const GOOSE_CHANNELS = [
  {
    "id": "us_air",
    "label": "US空派",
    "carrier": "4px",
    "note": "发美西，周4-6不发空派"
  },
  {
    "id": "us_fast",
    "label": "US快船-分仓",
    "carrier": "YT：美森正班卡派",
    "note": "临近过季产品单独走美森美西仓"
  },
  {
    "id": "us_slow",
    "label": "US慢船-分仓",
    "carrier": "YT：美森正班/以星/EXX",
    "note": "箱重控11-21kg，按23kg估算箱数"
  },
  {
    "id": "ca_slow",
    "label": "CA慢船/YYZ+YHM",
    "carrier": "YT：加拿大海运卡派星速达A1",
    "note": "发票数量填多15%"
  },
  {
    "id": "ca_fast",
    "label": "CA快船/YYZ+YHM",
    "carrier": "NZ：加拿大海运卡派含税-快线",
    "note": "发票数量填多15%"
  }
];

// Month-day cutoff for Matson US-West shipping (from 发货计划.xlsm 「其他」)
export const SEASON_DEADLINES = [
  {
    "season": "Mardi Gras (狂欢节)",
    "mmdd": "12-14"
  },
  {
    "season": "情人节",
    "mmdd": "12-14"
  },
  {
    "season": "圣帕特里克节",
    "mmdd": "01-27"
  },
  {
    "season": "复活节",
    "mmdd": "02-21"
  },
  {
    "season": "Cinco de Mayo (五月五日)",
    "mmdd": "03-19"
  },
  {
    "season": "赛马节 (Derby)",
    "mmdd": "03-19"
  },
  {
    "season": "赛车节（Indy 500）",
    "mmdd": "03-19"
  },
  {
    "season": "骄傲月",
    "mmdd": "05-04"
  },
  {
    "season": "婚礼季",
    "mmdd": "05-14"
  },
  {
    "season": "毕业舞会（Prom）",
    "mmdd": "05-04"
  },
  {
    "season": "独立日",
    "mmdd": "05-14"
  },
  {
    "season": "返校季 (Back to School)",
    "mmdd": "07-19"
  },
  {
    "season": "啤酒节",
    "mmdd": "07-19"
  },
  {
    "season": "万圣节",
    "mmdd": "09-05"
  },
  {
    "season": "感恩节",
    "mmdd": "09-27"
  },
  {
    "season": "圣诞节",
    "mmdd": "10-27"
  },
  {
    "season": "春季 (Spring)",
    "mmdd": "04-03"
  },
  {
    "season": "雨季 (Rainy)",
    "mmdd": "03-14"
  },
  {
    "season": "夏季 (Summer)",
    "mmdd": "06-08"
  },
  {
    "season": "秋季 (Autumn)",
    "mmdd": "09-03"
  },
  {
    "season": "冬季 (Winter)",
    "mmdd": "11-23"
  },
  {
    "season": "浴袍",
    "mmdd": "04-13"
  },
  {
    "season": "职业：园丁",
    "mmdd": "04-03"
  }
];

export const GOOSE_CATALOG_SEED = {
  "HM100039_PU": {
    "sku": "HM100039_PU",
    "gigaMsku": "GKY-HM100039_PU",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰鹅服（护士服+帽子+口罩+听诊器）",
    "season": "四季",
    "weightG": 120,
    "multiShop": false,
    "dualSku": false
  },
  "HM100040_PU": {
    "sku": "HM100040_PU",
    "gigaMsku": "GKY-HM100040_PU",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰魔法斗篷（衣服+假发）",
    "season": "万圣节",
    "weightG": 200,
    "multiShop": false,
    "dualSku": false
  },
  "HM100041_GR": {
    "sku": "HM100041_GR",
    "gigaMsku": "CCT_HM100041_GR",
    "ingozenMsku": "",
    "name": "家居用品（含税）门廊鹅服饰绿色圣诞戴帽装饰套装（帽子+衣服+灯带）",
    "season": "圣诞",
    "weightG": 150,
    "multiShop": false,
    "dualSku": true
  },
  "HM100038_DR": {
    "sku": "HM100038_DR",
    "gigaMsku": "CCT_HM100038_DR",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰鹅服万圣节日（幽灵装扮+南瓜包+花园旗+2米灯带）",
    "season": "万圣节",
    "weightG": 150,
    "multiShop": false,
    "dualSku": true
  },
  "HM100035_BR": {
    "sku": "HM100035_BR",
    "gigaMsku": "GKY-HM100035_BR",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰豹纹拼接鹅服（大竖起帽子+高领竖起衣服）",
    "season": "冬季",
    "weightG": 150,
    "multiShop": false,
    "dualSku": true
  },
  "HM100036_GR": {
    "sku": "HM100036_GR",
    "gigaMsku": "CCT_HM100036_GR",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰带绿色假发黑白条纹外套可调节领带套装",
    "season": "万圣节",
    "weightG": 110,
    "multiShop": false,
    "dualSku": true
  },
  "HM100037_BL": {
    "sku": "HM100037_BL",
    "gigaMsku": "CCT_HM100037_BL",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰稻草人装饰鹅服 （帽子+衣服+蝙蝠）",
    "season": "秋季",
    "weightG": 120,
    "multiShop": false,
    "dualSku": true
  },
  "HM100034_WR": {
    "sku": "HM100034_WR",
    "gigaMsku": "GKY-HM100034_WR",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰圣诞鹅服（蝴蝶结+白色毛披肩+衣服）",
    "season": "圣诞",
    "weightG": 150,
    "multiShop": false,
    "dualSku": true
  },
  "HM100020_GGR": {
    "sku": "HM100020_GGR",
    "gigaMsku": "HM100020_GGR",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰沙滩度假风（18CM草帽+105CM黄色花环+沙滩风格衣服）草绿色叶子",
    "season": "夏季",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "HM100021_Y": {
    "sku": "HM100021_Y",
    "gigaMsku": "HM100021_Y-1",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰沙滩度假风（18CM草帽+105CM橙色花环+菠萝印花鹅服）黄色菠萝",
    "season": "清仓",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "HM100022_Y": {
    "sku": "HM100022_Y",
    "gigaMsku": "HM100022_Y",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰比基尼风格波点印花鹅服套装（帽子+鹅服） 黄色波点",
    "season": "清仓",
    "weightG": 100,
    "multiShop": false,
    "dualSku": false
  },
  "HM100019_ZHYP": {
    "sku": "HM100019_ZHYP",
    "gigaMsku": "HM100019_RR",
    "ingozenMsku": "",
    "name": "庭院用品 门廊鹅浴袍（大鹅服饰+假发+4个发圈+1支假烟）组合+贴纸",
    "season": "浴袍",
    "weightG": 200,
    "multiShop": false,
    "dualSku": true
  },
  "HM100026_ZHUHE": {
    "sku": "HM100026_ZHUHE",
    "gigaMsku": "GKY-HM100026_ZHUHE",
    "ingozenMsku": "",
    "name": "家居用品 门廊鹅服饰单个大蝴蝶节款三件套（秋季枫叶南瓜+万圣节日+圣诞图案印花）",
    "season": "清仓",
    "weightG": 180,
    "multiShop": false,
    "dualSku": false
  },
  "HM100027_Y": {
    "sku": "HM100027_Y",
    "gigaMsku": "GKY-HM100027_Y",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰秋季枫叶鹅服装饰（衣服+蕾丝花边帽子）",
    "season": "秋季",
    "weightG": 170,
    "multiShop": false,
    "dualSku": false
  },
  "HM100028_PL": {
    "sku": "HM100028_PL",
    "gigaMsku": "CCT_HM100028_PL",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰秋季格子枫叶南瓜鹅服装饰（衣服+蕾丝蝴蝶结帽子+手拿枫叶）",
    "season": "秋季",
    "weightG": 180,
    "multiShop": false,
    "dualSku": true
  },
  "HM100026_B": {
    "sku": "HM100026_B",
    "gigaMsku": "GKY-HM100026_B",
    "ingozenMsku": "",
    "name": "庭院装饰 门廊鹅服饰单个大蝴蝶节款 黑色万圣南瓜印花",
    "season": "清仓",
    "weightG": 60,
    "multiShop": false,
    "dualSku": false
  },
  "HM100026_R": {
    "sku": "HM100026_R",
    "gigaMsku": "GKY-HM100026_R",
    "ingozenMsku": "",
    "name": "家居用品 门廊鹅服饰单个大蝴蝶节款 国旗款印花",
    "season": "清仓",
    "weightG": 60,
    "multiShop": false,
    "dualSku": false
  },
  "HM100026_Y": {
    "sku": "HM100026_Y",
    "gigaMsku": "GKY-HM100026_Y",
    "ingozenMsku": "",
    "name": "庭院装饰 门廊鹅服饰单个大蝴蝶节款 秋季枫叶南瓜印花",
    "season": "清仓",
    "weightG": 60,
    "multiShop": false,
    "dualSku": false
  },
  "HM100026_GR": {
    "sku": "HM100026_GR",
    "gigaMsku": "GKY-HM100026_GR",
    "ingozenMsku": "",
    "name": "庭院装饰 门廊鹅服饰单个大蝴蝶节款 圣诞图案印花",
    "season": "清仓",
    "weightG": 60,
    "multiShop": false,
    "dualSku": false
  },
  "HM100026_BR": {
    "sku": "HM100026_BR",
    "gigaMsku": "GKY-HM100026_BR",
    "ingozenMsku": "",
    "name": "家居用品 门廊鹅服饰单个大蝴蝶节款 豹纹印花",
    "season": "清仓",
    "weightG": 60,
    "multiShop": false,
    "dualSku": false
  },
  "HM100013_R": {
    "sku": "HM100013_R",
    "gigaMsku": "HM100013_R",
    "ingozenMsku": "",
    "name": "家居用品 定制门廊鹅服饰春季鹅服蝴蝶印花帽子衣服套装（帽子+衣服）",
    "season": "春季",
    "weightG": 100,
    "multiShop": false,
    "dualSku": false
  },
  "HM100014_GR": {
    "sku": "HM100014_GR",
    "gigaMsku": "HM100014_GR",
    "ingozenMsku": "",
    "name": "家居用品 定制门廊鹅服饰春季鹅服碎花印花帽子衣服套装（帽子+衣服）",
    "season": "春季",
    "weightG": 110,
    "multiShop": false,
    "dualSku": true
  },
  "HM100015_PK": {
    "sku": "HM100015_PK",
    "gigaMsku": "HM100015_PK",
    "ingozenMsku": "",
    "name": "家居用品 复活节门廊鹅衣服彩蛋兔子印花鹅衣服+胸针兔子",
    "season": "清仓",
    "weightG": 100,
    "multiShop": false,
    "dualSku": false
  },
  "HM100006_YP": {
    "sku": "HM100006_YP",
    "gigaMsku": "HM100006_YP",
    "ingozenMsku": "",
    "name": "家居用品 门廊鹅服饰浴袍双面绒度假风三件套（头饰+衣服+黄瓜饰品）",
    "season": "浴袍",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "HM100024_NB": {
    "sku": "HM100024_NB",
    "gigaMsku": "HM100024_NB",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰独立日国旗款（鹅服+蝴蝶结头饰+国旗一套+单独空心杆2根）+贴纸",
    "season": "独立日",
    "weightG": 110,
    "multiShop": false,
    "dualSku": false
  },
  "HM100025_PK": {
    "sku": "HM100025_PK",
    "gigaMsku": "HM100025_PK",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰浅粉色浴袍（鹅服+腰带+定制浴袍）单独搭配眼镜 浅粉色",
    "season": "浴袍",
    "weightG": 160,
    "multiShop": false,
    "dualSku": false
  },
  "HM100026_7ZU": {
    "sku": "HM100026_7ZU",
    "gigaMsku": "GKY-HM100026_7ZU",
    "ingozenMsku": "",
    "name": "家居用品 门廊鹅服饰组合款8件套",
    "season": "清仓",
    "weightG": 430,
    "multiShop": false,
    "dualSku": false
  },
  "HM100023_W": {
    "sku": "HM100023_W",
    "gigaMsku": "HM100023_W",
    "ingozenMsku": "",
    "name": "家居用品 门廊鹅服饰开学季数码印花鹅服（蝴蝶结头饰+衣服+书包） 白色",
    "season": "开学季",
    "weightG": 110,
    "multiShop": false,
    "dualSku": false
  },
  "HM100017_FS": {
    "sku": "HM100017_FS",
    "gigaMsku": "HM100017_FS",
    "ingozenMsku": "",
    "name": "庭院用品 邮箱罩防水四季邮箱套信箱罩 46*53cm磁吸款 定制组合4件套",
    "season": "清仓",
    "weightG": 530,
    "multiShop": false,
    "dualSku": false
  },
  "HM100018_EA": {
    "sku": "HM100018_EA",
    "gigaMsku": "HM100018_EA",
    "ingozenMsku": "",
    "name": "庭院用品 46*53cm磁吸款复活节邮箱罩组合30*47cm兔子花园旗 定制组合2件套",
    "season": "清仓",
    "weightG": 60,
    "multiShop": false,
    "dualSku": false
  },
  "HM100018_SP": {
    "sku": "HM100018_SP",
    "gigaMsku": "HM100018_SP",
    "ingozenMsku": "",
    "name": "庭院用品 46*53cm磁吸款蜂鸟邮箱罩组合30*47cm花卉花园旗 定制组合2件套",
    "season": "清仓",
    "weightG": 60,
    "multiShop": false,
    "dualSku": false
  },
  "HM100016_YYD": {
    "sku": "HM100016_YYD",
    "gigaMsku": "HM100016_YYD",
    "ingozenMsku": "",
    "name": "家居用品 门廊鹅服饰雨衣装饰带帽子款（衣服+帽子+小黄鸭） 黄色",
    "season": "雨季",
    "weightG": 200,
    "multiShop": false,
    "dualSku": true
  },
  "HM100001_GO": {
    "sku": "HM100001_GO",
    "gigaMsku": "HM100001_GO",
    "ingozenMsku": "",
    "name": "汽车用品 Car Crash Cymbal出风口车载敲击镲片装饰品 现货 金色",
    "season": "清仓",
    "weightG": 110,
    "multiShop": false,
    "dualSku": false
  },
  "HM100001_KL": {
    "sku": "HM100001_KL",
    "gigaMsku": "HM100001_KL",
    "ingozenMsku": "",
    "name": "汽车用品 Car Crash Cymbal出风口车载敲击镲片装饰品 多色骷髅印花 1个装",
    "season": "清仓",
    "weightG": 110,
    "multiShop": false,
    "dualSku": false
  },
  "HM100006_3ZH": {
    "sku": "HM100006_3ZH",
    "gigaMsku": "HM100006_3ZH",
    "ingozenMsku": "",
    "name": "家居用品 大鹅门廊鹅（情人节）（复活节兔子）（绿叶节）三件套组合装",
    "season": "清仓",
    "weightG": 150,
    "multiShop": false,
    "dualSku": false
  },
  "HM100001_AR": {
    "sku": "HM100001_AR",
    "gigaMsku": "HM100001_AR",
    "ingozenMsku": "",
    "name": "汽车用品 Car Crash Cymbal出风口车载敲击镲片装饰品 现货 银色",
    "season": "清仓",
    "weightG": 110,
    "multiShop": false,
    "dualSku": false
  },
  "HM100006_DGR": {
    "sku": "HM100006_DGR",
    "gigaMsku": "HM100006_DGR1",
    "ingozenMsku": "",
    "name": "家居用品 大白鹅欢乐圣诞节日派对门廊鹅服套装（绿色帽子+衣服）",
    "season": "清仓",
    "weightG": 95,
    "multiShop": false,
    "dualSku": false
  },
  "HM100006_GR": {
    "sku": "HM100006_GR",
    "gigaMsku": "GKY-HM100006_GR",
    "ingozenMsku": "",
    "name": "家居用品 圣诞树门廊鹅衣服跨境圣诞节宠物衣服帽子披肩 加大三层40.5cm 绿色",
    "season": "圣诞",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "HM100006_GR2": {
    "sku": "HM100006_GR2",
    "gigaMsku": "HM100006_GR1",
    "ingozenMsku": "",
    "name": "家居用品 大鹅门廊鹅圣诞衣服仿真大白鹅圣诞节装饰圣诞老人 假发+衣服绿色",
    "season": "清仓",
    "weightG": 50,
    "multiShop": false,
    "dualSku": false
  },
  "HM100006_DBL": {
    "sku": "HM100006_DBL",
    "gigaMsku": "HM100006_DBL",
    "ingozenMsku": "",
    "name": "家居用品 门廊鹅衣服万圣稻草人+草帽",
    "season": "清仓",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "HM100006_R": {
    "sku": "HM100006_R",
    "gigaMsku": "HM100006_R",
    "ingozenMsku": "",
    "name": "家居用品 圣诞树门廊鹅衣服跨境圣诞节宠物衣服帽子披肩 加大三层40.5cm 红色",
    "season": "清仓",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "HM100006_R1": {
    "sku": "HM100006_R1",
    "gigaMsku": "HM100006_R1",
    "ingozenMsku": "",
    "name": "家居用品 大鹅门廊鹅圣诞衣服仿真大白鹅圣诞节装饰圣诞老人 假发+衣服红色",
    "season": "清仓",
    "weightG": 50,
    "multiShop": false,
    "dualSku": false
  },
  "HM100006_Y": {
    "sku": "HM100006_Y",
    "gigaMsku": "HM100006_Y",
    "ingozenMsku": "",
    "name": "家居用品 门廊鹅衣服圣诞南瓜款（帽子+衣服）橘黄色",
    "season": "清仓",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "HM100006_OR": {
    "sku": "HM100006_OR",
    "gigaMsku": "HM100006_OR",
    "ingozenMsku": "",
    "name": "家居用品 门廊鹅衣服枫叶款（帽子+衣服）橘红色",
    "season": "清仓",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "HM100030_DR": {
    "sku": "HM100030_DR",
    "gigaMsku": "GKY-HM100030_DR",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰开学季鹅服搭配蝴蝶结+小本子",
    "season": "开学季",
    "weightG": 120,
    "multiShop": false,
    "dualSku": false
  },
  "HM100031_PU": {
    "sku": "HM100031_PU",
    "gigaMsku": "CCT_HM100031_PU",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰老奶奶装饰（鹅服+无镜片眼镜+珍珠项链+雪花金底绿钻胸针+高温丝假发）",
    "season": "四季",
    "weightG": 125,
    "multiShop": false,
    "dualSku": true
  },
  "HM100033_DBL": {
    "sku": "HM100033_DBL",
    "gigaMsku": "CCT_HM100033_DBL-2",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰护士服（帽子+衣服+听诊器）",
    "season": "四季",
    "weightG": 110,
    "multiShop": false,
    "dualSku": true
  },
  "HM100029_Y": {
    "sku": "HM100029_Y",
    "gigaMsku": "GKY-HM100029_Y",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰大蝴蝶结头饰和大鹅罩篷两件套",
    "season": "四季",
    "weightG": 120,
    "multiShop": false,
    "dualSku": false
  },
  "HM100042_R": {
    "sku": "HM100042_R",
    "gigaMsku": "GKY-HM100042_R",
    "ingozenMsku": "",
    "name": "家居用品（含税）门廊鹅服饰圣诞印花圣诞树立体装饰",
    "season": "圣诞",
    "weightG": 150,
    "multiShop": false,
    "dualSku": true
  },
  "HM100043_B": {
    "sku": "HM100043_B",
    "gigaMsku": "CCT_HM100043_B",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰警察装扮套装（警帽+字母鹅服+竹节棍+眼镜）",
    "season": "四季",
    "weightG": 250,
    "multiShop": false,
    "dualSku": false
  },
  "HM100044_DBL": {
    "sku": "HM100044_DBL",
    "gigaMsku": "GKY-HM100044_DBL",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰COS装饰（假发+衣服+国旗胸针+国旗+2空心杆）",
    "season": "四季",
    "weightG": 150,
    "multiShop": false,
    "dualSku": false
  },
  "HM100045_W": {
    "sku": "HM100045_W",
    "gigaMsku": "CCT_HM100045_W",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰硬布圣诞树造型装饰（头部带五角星）",
    "season": "圣诞",
    "weightG": 150,
    "multiShop": false,
    "dualSku": false
  },
  "HM100047_W": {
    "sku": "HM100047_W",
    "gigaMsku": "GKY-HM100047_W_1",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰冬季带帽子浴袍装扮套装（羊羔帽子+衣服+腰带+管子）",
    "season": "圣诞",
    "weightG": 210,
    "multiShop": false,
    "dualSku": false
  },
  "HM100048_ZU": {
    "sku": "HM100048_ZU",
    "gigaMsku": "CCT_HM100048_ZU",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰圣诞雪人鹅服装扮 （帽子+围巾+衣服）和花园旗帜组合装",
    "season": "冬季",
    "weightG": 150,
    "multiShop": false,
    "dualSku": true
  },
  "HM100049_R": {
    "sku": "HM100049_R",
    "gigaMsku": "GKY-HM100049_R",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰啦啦操鹅服装扮 （蝴蝶结+衣服+双手彩带）",
    "season": "四季",
    "weightG": 150,
    "multiShop": false,
    "dualSku": false
  },
  "HM100050_B": {
    "sku": "HM100050_B",
    "gigaMsku": "CCT_HM100050_B",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰豹纹浴袍鹅服搭配（假发+发卷+假烟+鹅服）",
    "season": "浴袍",
    "weightG": 180,
    "multiShop": false,
    "dualSku": false
  },
  "HM100053_R": {
    "sku": "HM100053_R",
    "gigaMsku": "GKY-HM100053_R",
    "ingozenMsku": "",
    "name": "家居用品（含税）门廊鹅服饰小丑造型23英寸大白鹅节日庭院装饰（头饰+衣服）",
    "season": "万圣节",
    "weightG": 150,
    "multiShop": false,
    "dualSku": false
  },
  "HM100054_RP": {
    "sku": "HM100054_RP",
    "gigaMsku": "CCT_HM100054_RP",
    "ingozenMsku": "",
    "name": "家居用品（含税）门廊鹅服饰火鸡造型庭院装饰（头饰+衣服+花园旗）",
    "season": "感恩节",
    "weightG": 150,
    "multiShop": false,
    "dualSku": false
  },
  "HM100055_ZUHE": {
    "sku": "HM100055_ZUHE",
    "gigaMsku": "GKY-HM100055_ZUHE",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰格子鹅服组和套装（男款风格格子装扮+女款大蝴蝶结套装）两件套",
    "season": "四季",
    "weightG": 300,
    "multiShop": false,
    "dualSku": false
  },
  "HM100056_CO1": {
    "sku": "HM100056_CO1",
    "gigaMsku": "GKY-HM100056_CO1",
    "ingozenMsku": "",
    "name": "家居用品（现货） 门廊鹅服饰万圣节日木乃伊-4件套鹅服装扮 （帽子+绑带两捆+项链+耳环）+2个蜘蛛",
    "season": "万圣节",
    "weightG": 100,
    "multiShop": false,
    "dualSku": false
  },
  "HM100057_R": {
    "sku": "HM100057_R",
    "gigaMsku": "GKY-HM100057_R",
    "ingozenMsku": "",
    "name": "家居用品（现货） 门廊鹅服饰海盗船长-6件套鹅服装装扮套装（帽子+眼罩+衣服+钩子+望远镜+项链）",
    "season": "万圣节",
    "weightG": 110,
    "multiShop": false,
    "dualSku": false
  },
  "HM100058_W": {
    "sku": "HM100058_W",
    "gigaMsku": "GKY-HM100058_W",
    "ingozenMsku": "",
    "name": "家居用品（现货） 门廊鹅服饰血衣护士-3件套鹅服组和套装（帽子+衣服+假刀）+1个蜘蛛",
    "season": "万圣节",
    "weightG": 90,
    "multiShop": false,
    "dualSku": false
  },
  "HM100059_W": {
    "sku": "HM100059_W",
    "gigaMsku": "CCT_HM100059_W",
    "ingozenMsku": "",
    "name": "家居用品（现货） 门廊鹅服饰蜘蛛网幽灵diy套装（黑色羽毛帽子+3个蜘蛛+假手）",
    "season": "万圣节",
    "weightG": 120,
    "multiShop": false,
    "dualSku": false
  },
  "HM100060_PU": {
    "sku": "HM100060_PU",
    "gigaMsku": "CCT_HM100060_PU",
    "ingozenMsku": "",
    "name": "家居用品（含税）门廊鹅服饰紫色黑猫蕾丝鹅裙子+2个蜘蛛2个蝙蝠",
    "season": "万圣节",
    "weightG": 120,
    "multiShop": false,
    "dualSku": false
  },
  "HM100061_W": {
    "sku": "HM100061_W",
    "gigaMsku": "CCT_HM100061_W-3",
    "ingozenMsku": "",
    "name": "家居用品（现货）门廊鹅服饰白色开学季鹅裙子（帽子+背包+铅笔+衣服+黑色眼镜）",
    "season": "开学季",
    "weightG": 100,
    "multiShop": false,
    "dualSku": false
  },
  "HM100062_B": {
    "sku": "HM100062_B",
    "gigaMsku": "GKY-HM100062_B",
    "ingozenMsku": "",
    "name": "家居用品（现货搭配）门廊鹅服饰星期三cos亚当斯一家女主服套装（假发+衣服+荧光色假手）",
    "season": "万圣节",
    "weightG": 150,
    "multiShop": false,
    "dualSku": false
  },
  "HM100062_DGR": {
    "sku": "HM100062_DGR",
    "gigaMsku": "GKY-HM100062_DGR",
    "ingozenMsku": "",
    "name": "家居用品（现货）门廊鹅服饰绿色开学季鹅裙子（红色帽子+背包+白色翻领衣服+黑色眼镜）",
    "season": "开学季",
    "weightG": 110,
    "multiShop": false,
    "dualSku": false
  },
  "HM100063_R": {
    "sku": "HM100063_R",
    "gigaMsku": "CCT_HM100063_R",
    "ingozenMsku": "",
    "name": "家居用品（现货）门廊鹅服饰圣诞门廊鹅衣服节日套装(帽子+圣诞老人+衣服）",
    "season": "圣诞",
    "weightG": 250,
    "multiShop": false,
    "dualSku": false
  },
  "HM100064_PU": {
    "sku": "HM100064_PU",
    "gigaMsku": "CCT-HM100064_PU",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰紫色卫衣款（眼镜+假烟+衣服）",
    "season": "浴袍",
    "weightG": 100,
    "multiShop": false,
    "dualSku": true
  },
  "HM100065_WB": {
    "sku": "HM100065_WB",
    "gigaMsku": "CCT_HM100065_WB",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰条纹斗篷（头纱+衣服）",
    "season": "万圣节",
    "weightG": 110,
    "multiShop": false,
    "dualSku": false
  },
  "HM100066_W": {
    "sku": "HM100066_W",
    "gigaMsku": "GKY-HM100066_W",
    "ingozenMsku": "",
    "name": "家居用品（现货） 门廊鹅服饰万圣节爆眼血衣-2件套 （眼珠+衣服）",
    "season": "万圣节",
    "weightG": 40,
    "multiShop": false,
    "dualSku": false
  },
  "HM100067_PU": {
    "sku": "HM100067_PU",
    "gigaMsku": "CCT_HM100067_PU",
    "ingozenMsku": "",
    "name": "家居用品（现货） 门廊鹅服饰紫色蜘蛛礼服-3件套（帽子+衣服+蜘蛛）",
    "season": "万圣节",
    "weightG": 250,
    "multiShop": false,
    "dualSku": false
  },
  "HM100068_BK": {
    "sku": "HM100068_BK",
    "gigaMsku": "CCT_HM100068_BK",
    "ingozenMsku": "",
    "name": "家居用品（现货） 门廊鹅服饰夜光鹅服装饰",
    "season": "万圣节",
    "weightG": 180,
    "multiShop": false,
    "dualSku": false
  },
  "HM100070_W": {
    "sku": "HM100070_W",
    "gigaMsku": "GKY-HM100070_W",
    "ingozenMsku": "",
    "name": "家居用品（现货） 门廊鹅服饰火鸡套装节日氛围 （帽子+衣服+花园旗）",
    "season": "感恩节",
    "weightG": 100,
    "multiShop": false,
    "dualSku": false
  },
  "HM100072_R": {
    "sku": "HM100072_R",
    "gigaMsku": "GKY-HM100072_R",
    "ingozenMsku": "",
    "name": "家居用品（现货搭配）门廊鹅服饰衣服帽子围巾圣诞老人衣服（帽子+围巾+衣服+颜色墨镜）",
    "season": "圣诞",
    "weightG": 150,
    "multiShop": false,
    "dualSku": false
  },
  "HM100073_BK": {
    "sku": "HM100073_BK",
    "gigaMsku": "GKY-HM100073_BK",
    "ingozenMsku": "",
    "name": "家居用品（现货） 门廊鹅服饰万圣女巫套装装扮（四件套）",
    "season": "万圣节",
    "weightG": 110,
    "multiShop": false,
    "dualSku": false
  },
  "HM100075_Y": {
    "sku": "HM100075_Y",
    "gigaMsku": "CCT_HM100075_Y",
    "ingozenMsku": "",
    "name": "家居用品（现货） 门廊鹅服饰感恩节枫叶套装",
    "season": "感恩节",
    "weightG": 40,
    "multiShop": false,
    "dualSku": false
  },
  "HM100076_R": {
    "sku": "HM100076_R",
    "gigaMsku": "GKY-HM100076_R",
    "ingozenMsku": "",
    "name": "家居用品（含税）门廊鹅服饰圣诞组合装两件套（034+072）",
    "season": "圣诞",
    "weightG": 340,
    "multiShop": false,
    "dualSku": false
  },
  "HM100077_Y": {
    "sku": "HM100077_Y",
    "gigaMsku": "CCT_HM100077_Y",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰造型设计水果香蕉",
    "season": "万圣节",
    "weightG": 120,
    "multiShop": false,
    "dualSku": false
  },
  "HM100078_GR": {
    "sku": "HM100078_GR",
    "gigaMsku": "CCT_HM100078_GR",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰造型设计蔬菜辣椒",
    "season": "万圣节",
    "weightG": 120,
    "multiShop": false,
    "dualSku": false
  },
  "HM100079_KA": {
    "sku": "HM100079_KA",
    "gigaMsku": "CCT_HM100079_KA",
    "ingozenMsku": "",
    "name": "家居用品（现货含税） 门廊鹅服饰造型设计便便",
    "season": "万圣节",
    "weightG": 120,
    "multiShop": false,
    "dualSku": false
  },
  "HM100080_KA": {
    "sku": "HM100080_KA",
    "gigaMsku": "CCT_HM100080_KA",
    "ingozenMsku": "",
    "name": "家居用品（现货含税） 门廊鹅服饰 冬季麋鹿套装设计搭配眼镜（麋鹿帽子+眼镜+衣服）",
    "season": "圣诞",
    "weightG": 150,
    "multiShop": false,
    "dualSku": false
  },
  "HM100081_B": {
    "sku": "HM100081_B",
    "gigaMsku": "GKY-HM100081_B",
    "ingozenMsku": "",
    "name": "家居用品（现货）门廊鹅服饰万圣节日黑色玫瑰骷髅+玫瑰花组合装",
    "season": "万圣节",
    "weightG": 140,
    "multiShop": false,
    "dualSku": false
  },
  "HM100082_GR": {
    "sku": "HM100082_GR",
    "gigaMsku": "CCT_HM100082_GR",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰圣诞绿色鹅服套装（帽子+衣服+假花）",
    "season": "圣诞",
    "weightG": 140,
    "multiShop": false,
    "dualSku": false
  },
  "HM100085_GR": {
    "sku": "HM100085_GR",
    "gigaMsku": "GKY-HM100085_GR",
    "ingozenMsku": "",
    "name": "庭院用品（含税） 门廊鹅服饰带绿色假发黑白条纹外套可调节领带套装-两件套（036+065）",
    "season": "万圣节",
    "weightG": 340,
    "multiShop": false,
    "dualSku": false
  },
  "HM100086_ZU": {
    "sku": "HM100086_ZU",
    "gigaMsku": "GKY-HM100086_ZU",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰绿毛装扮（衣服+围巾+眼镜）",
    "season": "圣诞",
    "weightG": 180,
    "multiShop": false,
    "dualSku": false
  },
  "HM100087_ZU": {
    "sku": "HM100087_ZU",
    "gigaMsku": "CCT_HM100087_ZU",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰圣诞带帽子鹅服装饰（帽子+衣服）+眼镜",
    "season": "圣诞",
    "weightG": 180,
    "multiShop": false,
    "dualSku": false
  },
  "HM100083_B": {
    "sku": "HM100083_B",
    "gigaMsku": "CCT_HM100083_B",
    "ingozenMsku": "",
    "name": "家居用品（含税）门廊鹅服饰组合装（稻草人+幽灵+火鸡）三件套(037+038+054）",
    "season": "秋季",
    "weightG": 400,
    "multiShop": false,
    "dualSku": false
  },
  "HM100084_ZUHE": {
    "sku": "HM100084_ZUHE",
    "gigaMsku": "CCT_HM100084_ZUHE",
    "ingozenMsku": "",
    "name": "家居用品（含税）门廊鹅服饰组合装（情人节+雪人+圣诞树）（41+48+69）三件套",
    "season": "冬季",
    "weightG": 400,
    "multiShop": false,
    "dualSku": false
  },
  "HM100088_ZUHE": {
    "sku": "HM100088_ZUHE",
    "gigaMsku": "CCT_HM100088_ZUHE",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰组合装（碎花款+雨衣款+豹纹帽子款）（014+016+35）",
    "season": "春季",
    "weightG": 400,
    "multiShop": false,
    "dualSku": false
  },
  "HM100089_BR": {
    "sku": "HM100089_BR",
    "gigaMsku": "CCT_HM100089_BR",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰蛋糕节日鹅服装饰（蛋糕帽子+衣服+叉子+盘子）",
    "season": "四季",
    "weightG": 200,
    "multiShop": false,
    "dualSku": true
  },
  "HM100100-DRQJ": {
    "sku": "HM100100-DRQJ",
    "gigaMsku": "GKY-HM100100-DRQJ",
    "ingozenMsku": "",
    "name": "家居用品（现货）门廊鹅衣服冬日奇境三件套组合(42+35+69)",
    "season": "冬季",
    "weightG": 400,
    "multiShop": false,
    "dualSku": false
  },
  "HM100101-WZH": {
    "sku": "HM100101-WZH",
    "gigaMsku": "GKY-HM100101-WZH",
    "ingozenMsku": "",
    "name": "家居用品（现货）门廊鹅衣服组合冬季两件套组合（35+47）",
    "season": "冬季",
    "weightG": 350,
    "multiShop": false,
    "dualSku": false
  },
  "HM100032_ZUHE": {
    "sku": "HM100032_ZUHE",
    "gigaMsku": "GKY-HM100032_ZUHE",
    "ingozenMsku": "GKY-HM200032_ZUHE-IG",
    "name": "家居用品（含税） 门廊鹅服饰带帽子黄色格子款（帽子+衣服+花）",
    "season": "春季",
    "weightG": 120,
    "multiShop": true,
    "dualSku": true
  },
  "HM100046_LBL": {
    "sku": "HM100046_LBL",
    "gigaMsku": "CCT_HM100046_LBL",
    "ingozenMsku": "",
    "name": "庭院装饰（含税）门廊鹅服饰格子兔子装饰（耳朵+格子衣服+小胡萝卜+蓝色眼镜）",
    "season": "复活节",
    "weightG": 150,
    "multiShop": false,
    "dualSku": false
  },
  "HM100069_R": {
    "sku": "HM100069_R",
    "gigaMsku": "GKY-HM100069_R",
    "ingozenMsku": "GKY-HM200069_R-IG",
    "name": "庭院装饰（定制含税） 门廊鹅服饰情人节日鹅服装扮 （蝴蝶结+衣服）",
    "season": "情人节",
    "weightG": 150,
    "multiShop": true,
    "dualSku": true
  },
  "HM100103_PKZH": {
    "sku": "HM100103_PKZH",
    "gigaMsku": "CCT_HM100103_PKZH",
    "ingozenMsku": "",
    "name": "组合 家居用品（含税） 门廊鹅服饰情人节鹅服装饰（帽子+衣服+花园旗）",
    "season": "情人节",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "HM100107_GR": {
    "sku": "HM100107_GR",
    "gigaMsku": "",
    "ingozenMsku": "GKY-HM100107_GR-IG",
    "name": "家居用品（含税） 门廊鹅服饰春季花朵鹅服装饰（头饰+手拿花两朵+衣服）",
    "season": "春季",
    "weightG": 140,
    "multiShop": false,
    "dualSku": false
  },
  "HM100111_PK": {
    "sku": "HM100111_PK",
    "gigaMsku": "GKY-HM100111_PK",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰情人节邮箱布套装（头饰+衣服）",
    "season": "情人节",
    "weightG": 180,
    "multiShop": false,
    "dualSku": false
  },
  "HM100113_Y": {
    "sku": "HM100113_Y",
    "gigaMsku": "GKY-HM100113_Y",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰春季昆虫蜜蜂鹅服装扮（帽子＋衣服）",
    "season": "春季",
    "weightG": 120,
    "multiShop": false,
    "dualSku": false
  },
  "HM100090_YYZH": {
    "sku": "HM100090_YYZH",
    "gigaMsku": "CCT_HM100090_YYZH",
    "ingozenMsku": "",
    "name": "家居用品（现货） 门廊鹅服饰雨衣款式装饰搭配小黄鸭",
    "season": "雨季",
    "weightG": 120,
    "multiShop": false,
    "dualSku": true
  },
  "HM100091_RRZH": {
    "sku": "HM100091_RRZH",
    "gigaMsku": "GKY-HM100091_RRZH-1",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰紫红色戴帽雨衣组合款（雨衣+帽子+手拿咖啡杯）",
    "season": "雨季",
    "weightG": 280,
    "multiShop": false,
    "dualSku": true
  },
  "HM100093_ZUHE": {
    "sku": "HM100093_ZUHE",
    "gigaMsku": "CCT_HM100093_ZUHE",
    "ingozenMsku": "",
    "name": "家居用品（现货组合)门廊鹅衣服摇粒绒兔子挂牌套装（耳朵+衣服+挂牌+粉色郁金香）",
    "season": "复活节",
    "weightG": 150,
    "multiShop": false,
    "dualSku": false
  },
  "HM100094_Y": {
    "sku": "HM100094_Y",
    "gigaMsku": "GKY-HM100094_Y",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰大蝴蝶结头饰和大鹅罩篷两件套",
    "season": "春季",
    "weightG": 180,
    "multiShop": false,
    "dualSku": false
  },
  "HM100095_ZUHE": {
    "sku": "HM100095_ZUHE",
    "gigaMsku": "GKY-HM100095_ZUHE",
    "ingozenMsku": "GKY-HM200095_ZUHE-IG",
    "name": "家居用品（含税） 门廊鹅服饰复活节亮片鹅服装饰+眼镜+4米灯带　组合套装",
    "season": "复活节",
    "weightG": 180,
    "multiShop": true,
    "dualSku": true
  },
  "HM100102_PKZH": {
    "sku": "HM100102_PKZH",
    "gigaMsku": "CCT_HM100102_PK",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰粉色桃心浴袍（浴袍+腰带）",
    "season": "情人节",
    "weightG": 200,
    "multiShop": false,
    "dualSku": true
  },
  "HM100104_PK": {
    "sku": "HM100104_PK",
    "gigaMsku": "GKY-HM100104_PK-1",
    "ingozenMsku": "GKY-HM200104_PK-IG",
    "name": "家居用品（含税） 门廊鹅服饰复活节鹅服装扮（头饰+衣服+花篮+蛋）",
    "season": "复活节",
    "weightG": 160,
    "multiShop": true,
    "dualSku": true
  },
  "HM100105_ZUHE": {
    "sku": "HM100105_ZUHE",
    "gigaMsku": "GKY-HM100105_ZUHE-1",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰情人节鹅服装装扮组合",
    "season": "情人节",
    "weightG": 180,
    "multiShop": false,
    "dualSku": true
  },
  "HM100108_GR": {
    "sku": "HM100108_GR",
    "gigaMsku": "CCT_HM100108_GR",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰圣帕节日款式套装（帽子+衣服）",
    "season": "ST.P",
    "weightG": 120,
    "multiShop": false,
    "dualSku": false
  },
  "HM100109-SP1": {
    "sku": "HM100109-SP1",
    "gigaMsku": "CCT_HM100109-SP1",
    "ingozenMsku": "",
    "name": "家居用品（现货）门廊鹅衣服春季组合1（042+046+103）",
    "season": "春季",
    "weightG": 400,
    "multiShop": false,
    "dualSku": false
  },
  "HM100110-SP2": {
    "sku": "HM100110-SP2",
    "gigaMsku": "GKY-HM100110-SP2",
    "ingozenMsku": "",
    "name": "家居用品（现货）门廊鹅衣服春季组合2（014+035+069）",
    "season": "春季",
    "weightG": 400,
    "multiShop": false,
    "dualSku": false
  },
  "HM100106_ZUHE": {
    "sku": "HM100106_ZUHE",
    "gigaMsku": "CCT_HM100106_ZUHE",
    "ingozenMsku": "CCT_HM200106_ZUHE-IG",
    "name": "家居用品（含税） 门廊鹅服饰情人节亮片鹅服装饰+眼镜　组合套装",
    "season": "情人节",
    "weightG": 150,
    "multiShop": true,
    "dualSku": true
  },
  "HM100114_ZUHE": {
    "sku": "HM100114_ZUHE",
    "gigaMsku": "CCT_HM100114_ZUHE",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰新春季格子鹅服装饰（帽子+衣服+草莓１+草莓２）",
    "season": "春季",
    "weightG": 120,
    "multiShop": false,
    "dualSku": true
  },
  "HM100115_ZUHE": {
    "sku": "HM100115_ZUHE",
    "gigaMsku": "",
    "ingozenMsku": "CCT_HM100115_ZUHE-IG",
    "name": "家居用品（含税） 门廊鹅服饰蕾丝礼服裙装饰（头饰+项链+衣服+翅膀）",
    "season": "春季",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "HM100116_ZUHE": {
    "sku": "HM100116_ZUHE",
    "gigaMsku": "CCT_HM100116_ZUHE",
    "ingozenMsku": "CCT_HM200116_ZUHE-IG",
    "name": "家居用品（含税） 门廊鹅服饰雨季青蛙鹅服装饰两件套",
    "season": "春季",
    "weightG": 180,
    "multiShop": true,
    "dualSku": true
  },
  "HM100117_ZUHE": {
    "sku": "HM100117_ZUHE",
    "gigaMsku": "CCT_HM100117_ZUHE",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰新年鹅服金银亮片装饰套装（头饰+衣服）",
    "season": "新年",
    "weightG": 150,
    "multiShop": false,
    "dualSku": false
  },
  "HM100118_ZUHE": {
    "sku": "HM100118_ZUHE",
    "gigaMsku": "GKY-HM100118_ZUHE",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰生日鹅服装饰套装（头饰+衣服）",
    "season": "四季",
    "weightG": 150,
    "multiShop": false,
    "dualSku": false
  },
  "HM100119_PKR": {
    "sku": "HM100119_PKR",
    "gigaMsku": "GKY-HM100119_PKR-1",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰情人节鹅服防精灵造型装饰（帽子+衣服+桃心牌子）",
    "season": "情人节",
    "weightG": 150,
    "multiShop": false,
    "dualSku": true
  },
  "HM100120_Y": {
    "sku": "HM100120_Y",
    "gigaMsku": "",
    "ingozenMsku": "CCT_HM100120_Y-IG",
    "name": "家居用品（含税） 门廊鹅服饰夏日太阳花（头饰+衣服）",
    "season": "春季",
    "weightG": 150,
    "multiShop": false,
    "dualSku": false
  },
  "HM100121_ZUHE": {
    "sku": "HM100121_ZUHE",
    "gigaMsku": "GKY-HM100121_ZUHE",
    "ingozenMsku": "",
    "name": "家居用品（组合） 门廊鹅服饰情人节门廊鹅裙子爱心印花装饰(帽子+衣服+玫瑰花+吊牌）",
    "season": "情人节",
    "weightG": 120,
    "multiShop": false,
    "dualSku": false
  },
  "HM100122_PKR": {
    "sku": "HM100122_PKR",
    "gigaMsku": "CCT_HM100122_PKR",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰情人节鹅服防男款精灵造型装饰（帽子+胡子+衣服+牌子）",
    "season": "情人节",
    "weightG": 150,
    "multiShop": false,
    "dualSku": true
  },
  "HM100123_ZUHE": {
    "sku": "HM100123_ZUHE",
    "gigaMsku": "",
    "ingozenMsku": "GKY-HM100123_ZUHE-IG",
    "name": "家居用品（含税） 门廊鹅服饰春季田园园丁装扮（帽子+衣服+手上铲子+向日葵）",
    "season": "春季",
    "weightG": 150,
    "multiShop": false,
    "dualSku": false
  },
  "HM100124_ZUHE": {
    "sku": "HM100124_ZUHE",
    "gigaMsku": "GKY-HM100124_ZUHE",
    "ingozenMsku": "",
    "name": "家居用品（现货） 门廊鹅服饰圣帕特里克节门廊鹅衣服（鹅服+吊牌）",
    "season": "ST.P",
    "weightG": 120,
    "multiShop": false,
    "dualSku": false
  },
  "HM100129_GR": {
    "sku": "HM100129_GR",
    "gigaMsku": "CCT_HM100129_GR",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰圣帕鹅服仿男款款精灵造型装饰（帽子+衣服）",
    "season": "ST.P",
    "weightG": 150,
    "multiShop": false,
    "dualSku": true
  },
  "HM100133_ZUHE": {
    "sku": "HM100133_ZUHE",
    "gigaMsku": "",
    "ingozenMsku": "CCT_HM100133_ZUHE-IG",
    "name": "家居用品（含税） 门廊鹅服饰春季小蜜蜂鹅服装饰组合（网纱鹅服裙+翅膀）",
    "season": "春季",
    "weightG": 170,
    "multiShop": false,
    "dualSku": false
  },
  "HM100131_R": {
    "sku": "HM100131_R",
    "gigaMsku": "CCT_HM100131_R",
    "ingozenMsku": "",
    "name": "庭院装饰（含税） 门廊鹅服饰情人节礼盒装饰套装（头饰+衣服）",
    "season": "情人节",
    "weightG": 120,
    "multiShop": false,
    "dualSku": true
  },
  "HM100127_ZUHE": {
    "sku": "HM100127_ZUHE",
    "gigaMsku": "GKY-HM100127_ZUHE",
    "ingozenMsku": "",
    "name": "庭院装饰（含税） 门廊鹅服饰狂欢节鹅服装饰套装（面罩+衣服）",
    "season": "狂欢节",
    "weightG": 120,
    "multiShop": false,
    "dualSku": false
  },
  "HM100135_ZUHE": {
    "sku": "HM100135_ZUHE",
    "gigaMsku": "",
    "ingozenMsku": "GKY-HM100135_ZUHE-IG",
    "name": "庭院装饰（含税） 门廊鹅服饰春季花卉鹅服装饰组合（花+服饰）",
    "season": "春季",
    "weightG": 180,
    "multiShop": false,
    "dualSku": false
  },
  "HM100130_PGR": {
    "sku": "HM100130_PGR",
    "gigaMsku": "GKY-HM100130_PGR",
    "ingozenMsku": "",
    "name": "庭院装饰（含税） 门廊鹅服饰圣帕鹅服仿女款精灵造型装饰（帽子+衣服）",
    "season": "ST.P",
    "weightG": 150,
    "multiShop": false,
    "dualSku": false
  },
  "HM100137_GRZH": {
    "sku": "HM100137_GRZH",
    "gigaMsku": "GKY-HM100137_GRZH",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰圣帕鹅服组合款（108和124）",
    "season": "ST.P",
    "weightG": 250,
    "multiShop": false,
    "dualSku": false
  },
  "HM100138_JLZH": {
    "sku": "HM100138_JLZH",
    "gigaMsku": "GKY-HM100138_JLZH",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰情人节男女精灵款组合（119和122）",
    "season": "情人节",
    "weightG": 300,
    "multiShop": false,
    "dualSku": false
  },
  "HM100139_STZH": {
    "sku": "HM100139_STZH",
    "gigaMsku": "GKY-HM100139_STZH",
    "ingozenMsku": "",
    "name": "家居用品（含税） 门廊鹅服饰绿叶男女精灵款组合（129和130）",
    "season": "ST.P",
    "weightG": 300,
    "multiShop": false,
    "dualSku": false
  },
  "HM100132_R": {
    "sku": "HM100132_R",
    "gigaMsku": "",
    "ingozenMsku": "GKY-HM100132_R-IG",
    "name": "庭院装饰（含税） 门廊鹅服饰公主裙额服装饰带翅膀（头饰+翅膀+衣服）组合款",
    "season": "春季",
    "weightG": 150,
    "multiShop": false,
    "dualSku": false
  },
  "HM100134_R": {
    "sku": "HM100134_R",
    "gigaMsku": "",
    "ingozenMsku": "GKY-HM100134_R-IG",
    "name": "庭院装饰（含税） 门廊鹅服饰春季草莓造型装饰",
    "season": "春季",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "HM100136_ZUHE": {
    "sku": "HM100136_ZUHE",
    "gigaMsku": "",
    "ingozenMsku": "CCT_HM100136_ZUHE-IG",
    "name": "家居用品（含税） 门廊鹅服饰春季蘑菇连衣裙鹅服装饰带包（帽子+衣服+包）",
    "season": "春季",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "HM100141_Y": {
    "sku": "HM100141_Y",
    "gigaMsku": "",
    "ingozenMsku": "GKY-HM100141_Y-IG",
    "name": "家居用品（含税） 门廊鹅服饰春季昆虫瓢虫鹅服装扮（头饰+衣服+翅膀）",
    "season": "春季",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "HM100140_ZUHE": {
    "sku": "HM100140_ZUHE",
    "gigaMsku": "",
    "ingozenMsku": "CCT_HM100140_ZUHE-IG",
    "name": "家居用品（含税） 门廊鹅服饰复活节兔子鹅服装扮（兔头饰+衣服+项链）",
    "season": "复活节",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "HM100143_ZUHE": {
    "sku": "HM100143_ZUHE",
    "gigaMsku": "",
    "ingozenMsku": "GKY-HM100143_ZUHE-IG",
    "name": "家居用品（含税） 门廊鹅服饰雨季鹅服装饰组合（黄鸭+衣服）",
    "season": "春季",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "HM100145_ZUHE": {
    "sku": "HM100145_ZUHE",
    "gigaMsku": "",
    "ingozenMsku": "CCT_HM100145_ZUHE-IG",
    "name": "家居用品（含税） 门廊鹅服饰七星瓢虫鹅服装饰（带翅膀）+眼镜组合",
    "season": "春季",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "HM100144_GRZH": {
    "sku": "HM100144_GRZH",
    "gigaMsku": "",
    "ingozenMsku": "GKY-HM100144_GRZH-IG",
    "name": "家居用品（含税） 门廊鹅服饰夏季格子裙子装饰（帽子+格子衣服）",
    "season": "春季",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "HM100142_GRZH": {
    "sku": "HM100142_GRZH",
    "gigaMsku": "",
    "ingozenMsku": "GKY-HM100142_GRZH-IG",
    "name": "家居用品（含税） 门廊鹅服饰天使鹅服装饰（头饰+衣服）",
    "season": "四季",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "HM100146_ZUHE": {
    "sku": "HM100146_ZUHE",
    "gigaMsku": "",
    "ingozenMsku": "CCT_HM100146_PK-IG",
    "name": "家居用品（含税） 门廊鹅服饰棒球女郎（帽子+衣服）",
    "season": "四季",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "IG100001_GR": {
    "sku": "IG100001_GR",
    "gigaMsku": "",
    "ingozenMsku": "CCT_IG100001_GR",
    "name": "家居用品（含税） 门廊鹅服饰春季瓢虫田园鹅服装饰（帽子+衣服）",
    "season": "春季",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "IG100002_ZUHE": {
    "sku": "IG100002_ZUHE",
    "gigaMsku": "",
    "ingozenMsku": "GKY-IG100002_ZUHE-IG",
    "name": "家居用品（含税） 门廊鹅服饰复夏季民族风腰果花印花鹅服装饰组合（头饰+衣服+花卉）",
    "season": "春季",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  },
  "IG100003_PK": {
    "sku": "IG100003_PK",
    "gigaMsku": "",
    "ingozenMsku": "CCT_IG100003_PK",
    "name": "家居用品（含税） 门廊鹅服饰复活节鹅服装饰（头饰+蝴蝶结+衣服）",
    "season": "复活节",
    "weightG": 130,
    "multiShop": false,
    "dualSku": false
  }
};
