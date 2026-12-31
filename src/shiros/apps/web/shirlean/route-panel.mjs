// Inspect the graph at ONE actual assignment, not just a formal tree shape.
import {bracketGraph,bracketRoute,bracketRecord,verifyBrackets,bracketSource} from './axis-brackets.mjs';

export function routePanel(host,kit,source,key,separate,data,record){
  const {make,box,note,button,field,treeCard,picker,stop,submitRoute,save,hr}=kit;
  const network=bracketGraph(source,data),names=network.vertices.map(i=>[i,data.rows[i].label]);
  const {vertices,pair,components,singles}=network;
  if(vertices.length<2){
    host.append(note('这份填写至多有一种合法括号，不能选出两种来比较。'));return;
  }
  const a=picker(names,record?.from??pair[0]),b=picker(names,record?.to??pair[1]);
  const out=box('block'),summary=make('details','help');
  summary.append(make('summary','','逐次只动一处有 '+singles.length+' 组，允许同转有 '+components.length+' 组'));
  const list=g=>g.map(c=>c.map(i=>i+1).join('、')).join('　/　');
  summary.append(note('编号以逐种列出的括号为准。斜线分开不能相通的各组。'),
    note('只动一处　'+list(singles)),note('允许同转　'+list(components)));
  const direction=([p,k,j])=>(p?p.replaceAll('l','左').replaceAll('r','右'):'根')+' · 第 '+j+' 轴'+(k==='assoc'?'向右':'向左');
  function run(){
    stop();out.replaceChildren();
    const first=+a.value,last=+b.value;
    const read=i=>data.rows[i].label;
    const rec=()=>bracketRecord(source,key,separate,first,last);
    let rungs=record?.rungs??0;
    function store(){
      try{save('Rotations.json',{...rec(),rungs})}catch(e){out.append(note(e.message))}
    }
    const route=bracketRoute(network,data,first,last);
    if(!route.connected){
      out.append(box('finding',make('strong','name','两端的外骨架不同'),button('存同转记录',store,'link')),
        note('把相邻同轴合成有序多支，两棵外树仍不同。只在同一轴上改括号，允许同时改也走不到。'));
      return;
    }
    if(!route.width){out.append(note('选中同一种括号，无须转动。'));return}
    const v=route.width;
    const widths=box('domain-facts');
    for(const [k,n] of [['最少同步处数',v],['转动总处数',route.places],['首次同面',route.rho+' 重']])
      widths.append(box('fact',make('span','small',k),make('strong','metric',n)));
    out.append(widths,note(v===1?'每次只改一处就能联通。':
      '最省也有一步必须同改 '+v+' 处。单独改其中一处时，较低轴需要的两个面就不再相同。'));
    const choices=route.steps.map((s,i)=>[i,(i+1)+'　'+read(s.from)+' → '+read(s.to)+'　·　'+s.width+' 处']);
    const pick=picker(choices,0),photo=box('block');
    function draw(){
      const s=route.steps[+pick.value],active=s.turns.map(t=>t[0]);
      photo.replaceChildren(note(s.turns.map(direction).join('　＋　')));
      const cards=box('views');
      for(const j of [s.from,s.to]){
        const t=data.rows[j];
        if(t.tree&&t.code.length<=230)cards.append(treeCard(read(j),t.tree,'',active));
        else cards.append(note(t.code));
      }
      photo.append(cards);
    }
    pick.addEventListener('change',draw);
    out.append(field('所选路线的每一步',pick),photo);draw();
    const ctl=picker([[0,'只写比较筒'],[1,'末份再写一层逆']],record?.rungs??0),doc=box('block');
    function write(){
      stop();doc.replaceChildren();
      try{
        rungs=+ctl.value;
        const plan=bracketSource(rec(),rungs);
        doc.append(note('转动只用同轴结合。两支可以在同一步一起放回。每次按原树核对后，另添 '+plan.count+' 个名字给比较及所选的逆。'));
        submitRoute(doc,plan);
      }catch(e){doc.append(note(e.message))}
    }
    out.append(box('tools',button('存同转记录',store),button('写成比较筒',write,'primary')),
      field('添名的范围',ctl),doc);
    ctl.addEventListener('change',write);
    if(route.omitted)doc.append(note(route.omitted));
    else write();
  }
  host.append(note('保持输入的顺序，每道接缝的轴号也不改。只在这份填写上比较。'),summary,
    box('domain-controls',field('起始括号',a),field('结束括号',b)),out);
  a.addEventListener('change',run);b.addEventListener('change',run);run();
}
export function checkRouteFile(file){
  if(file?.format!=='shirmath/brackets/1')return null;
  if(Object.hasOwn(file,'rungs')){
    if(![0,1].includes(file.rungs))throw Error('本页可取零层或一层逆。');
    const {rungs,...record}=file;
    return {...verifyBrackets(record),rungs};
  }
  return verifyBrackets(file);
}
