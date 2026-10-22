/* Shared by the isolated preview service and browser. */
(function(root,factory){const value=factory();if(typeof module==='object'&&module.exports)module.exports=value;else root.ShirosArtSchema=value;})(typeof window==='object'?window:globalThis,()=>{
 'use strict';
 const configs={
  painting:{label:'绘画',forms:{oil:'油画',watercolor:'水彩',ink:'水墨',drawing:'素描',print:'版画',other:'其他'},roles:{creator:'画家',collaborator:'合作创作',collection:'收藏机构'},facts:{created_on:'创作时间',medium:'媒材',support:'载体',dimensions:'尺寸',holding:'收藏地点',period:'时期',style:'流派'}},
  photography:{label:'摄影',forms:{documentary:'纪实',portrait:'人像',landscape:'风景',street:'街拍',still_life:'静物',abstract:'抽象',other:'其他'},roles:{creator:'摄影师',collaborator:'合作创作',subject:'被摄人物',collection:'收藏机构'},facts:{shot_on:'拍摄时间',location:'拍摄地点',process:'摄影工艺',equipment:'拍摄设备',dimensions:'尺寸',period:'时期',style:'风格'}},
  sculpture:{label:'装置',forms:{round:'雕塑 · 圆雕',relief:'雕塑 · 浮雕',installation:'现代装置艺术',public:'雕塑 · 公共雕塑',other:'其他装置'},roles:{creator:'艺术家',collaborator:'合作创作',fabricator:'制作',collection:'收藏机构'},facts:{created_on:'创作时间',medium:'媒材',technique:'制作工艺',dimensions:'尺寸',holding:'所在地点',period:'时期',style:'流派'},imageKinds:{photo:'照片',front:'正面',side:'侧面',back:'背面',detail:'局部'}},
  architecture:{label:'建筑',forms:{cultural:'文化建筑',residential:'居住建筑',public:'公共建筑',religious:'宗教建筑',landscape:'景观',interior:'室内空间',other:'其他'},roles:{creator:'建筑师',designer:'设计',engineer:'结构工程',client:'委托方',production:'设计机构',collaborator:'合作创作'},facts:{designed_on:'设计时间',completed_on:'建成时间',location:'所在地',function:'建筑用途',structure:'结构与材料',site_area:'占地面积',floor_area:'建筑面积',style:'风格'},imageKinds:{photo:'照片',plan:'平面图',elevation:'立面图',section:'剖面图',design:'设计图',model:'模型',detail:'细部'}},
  stage:{label:'戏剧',forms:{drama:'话剧',musical:'音乐剧',opera:'歌剧',traditional:'戏曲',dance:'舞蹈',performance:'表演艺术',other:'其他'},roles:{creator:'剧作家 / 创作者',director:'导演',actor:'演员',choreographer:'编舞',composer:'作曲',designer:'舞台设计',production:'制作团体',venue:'演出机构',collaborator:'合作创作'},facts:{created_on:'创作时间',premiere_on:'首演 / 演出日期',language:'语言',running_time:'演出时长',venue:'演出地点',period:'时期',style:'风格'},imageKinds:{photo:'剧照',poster:'海报',design:'舞台设计',detail:'细节'}}
 };
 const fields=[...new Set(['title','original_title','summary','background','personal_notes',...Object.values(configs).flatMap(c=>Object.keys(c.facts))])];
 const relationRoles=['拍摄对象','描绘','受其影响','引用','改编自','使用录音','场地','相关作品'];
 const levels={work:'作品',production:'舞台制作',performance:'具体演出'};
 const imageKinds=domain=>configs[domain]?.imageKinds||{photo:'图片',detail:'局部'};
 return {configs,fields,relationRoles,levels,imageKinds};
});
