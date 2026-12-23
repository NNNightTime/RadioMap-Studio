"use strict";
const demoSets=["city","terrain"].map((id,i)=>({id,label:i?"合成地形 · 演示":"城市街区 · 演示",models:{},demo:true,
  bands:i?[415,5775]:[2400,5900],names:Array.from({length:12},(_,j)=>(i?"Hill":"City")+"-"+String(j+1).padStart(2,"0")),initial:0}));
const descriptions={
  radiounet:"两阶段卷积网络，利用地形、发射机位置和频段预测路径损耗。",
  pmnet:"结合 K2 特征和发射机离地高度，预测月面路径损耗。",
  edge:"沿传播路径计算地形或建筑遮挡，估计单刃绕射附加损耗。",
  fspl:"根据三维距离和频率估算自由空间路径损耗，忽略遮挡。"
};
const frequency=mhz=>mhz===5775?"5.8 GHz":mhz>=1000?(mhz/1000)+" GHz":mhz+" MHz";
const modelNames={edge:"单刃绕射模型",fspl:"自由空间模型"};
const ds=$("#dataset"), sample=$("#sample"), model=$("#model"), run=$("#run"), save=$("#save");
const historyList=[];
let catalog=[],dataset,band,scene,result,version=0,busy=false,timer;
function status(text,bad=false){$("#status").textContent=text;$("#status").classList.toggle("bad",bad);}
function notify(text){const el=$("#toast");el.textContent=text;el.hidden=false;clearTimeout(timer);timer=setTimeout(()=>el.hidden=true,3600);}
function fill(select,entries){
  const options=document.createDocumentFragment();
  for(const [value,label] of entries)options.append(new Option(label,value));
  select.replaceChildren(options);
}
function choose(data,selection){
  dataset=data;ds.value=data.id;
  fill(sample,data.names.entries());sample.selectedIndex=selection?.index??data.initial;
  const options=Object.entries(data.models);
  options.sort(([a],[b])=>b.localeCompare(a));
  fill(model,[...options,...Object.entries(modelNames)]);
  if(selection)model.value=selection.model;
  band=selection?.band??data.bands[0];bands();description();
  return loadScene();
}
function changeSetting(){if(scene)invalidate();else loadScene();}
function bands(){
  const group=$("#bands");group.replaceChildren();
  if(dataset.bands.length>2){
    const select=document.createElement("select");select.setAttribute("aria-label","工作频段");
    fill(select,dataset.bands.map(b=>[b,frequency(b)]));select.value=band;
    select.onchange=()=>{band=+select.value;changeSetting();};group.append(select);
  }else for(const f of dataset.bands){
    const btn=document.createElement("button");btn.textContent=frequency(f);btn.classList.toggle("active",f===band);
    btn.setAttribute("aria-pressed",String(f===band));
    btn.onclick=()=>{if(f!==band){band=f;bands();changeSetting();}};group.append(btn);
  }
}
function description(){$("#desc").textContent=descriptions[model.value];}
function controls(){
  run.disabled=!scene||busy;save.disabled=!result;
  $("#run span").textContent=busy?"正在预测…":"运行预测";
  $("#shuffle").disabled=$("#prev").disabled=$("#next").disabled=dataset.names.length<2;
  for(const btn of all("[data-zoom]"))btn.disabled=btn.dataset.zoom==="input"?!scene:!result;
}
function invalidate(){
  version++;busy=false;result=null;
  $("#empty").hidden=false;$("#empty").textContent="点击「运行预测」生成地图";
  $("#outputLabel").textContent="路径损耗";
  $("#output + .legend .ramp").style.background="";$("#output + .legend .ticks").replaceChildren();
  for(const btn of all("[data-view]")){btn.disabled=true;btn.classList.toggle("active",btn.dataset.view==="pred");}
  $(".drop").hidden=true;save.setAttribute("aria-expanded","false");
  status("等待预测");metrics();controls();
}
async function fetchMap(path){
  const res=await fetch(path);
  if(!res.ok)throw Error("读取失败，状态码 "+res.status);
  if(res.status===204)return null;
  const values=new Float32Array(await res.arrayBuffer());
  if(!values.length||!Number.isInteger(Math.sqrt(values.length)))throw Error("地图尺寸不正确");
  return {values,get:key=>Number(res.headers.get("X-"+key))};
}
function drawScene(){
  const {h,x,y,n,city}=scene;
  $("#coords").textContent="("+x+", "+y+")";$("#size").textContent=n+" × "+n;
  $("#inputLabel").textContent=city?"建筑高度":dataset.id==="spectrum"?"地形与建筑高度":"相对高程";
  const bounds=Maps.range(h);if(bounds[0]===bounds[1])bounds[1]++;
  render("input",h,bounds,city?Maps.urban:Maps.land);
  $("#input canvas").style.visibility="";
}
async function loadScene(){
  scene=null;invalidate();const v=version, i=sample.selectedIndex, d=dataset;
  status("读取场景中");$("#input canvas").style.visibility="hidden";
  $("#coords").textContent=$("#size").textContent="";
  try{
    let next;
    if(d.demo) next=Maps.demo(d.id,i);
    else{
      const r=await fetchMap("/api/scene/"+d.id+"/"+i);
      next={h:r.values,x:r.get("Tx"),y:r.get("Ty"),n:Math.sqrt(r.values.length),scale:r.get("Scale"),city:d.id==="seer"};
    }
    if(v!==version)return false;
    scene=next;drawScene();status("场景已就绪");controls();
    $("#hint").textContent=d.demo?"合成演示场景，可点击输入图移动发射机。物理模型的估算结果仅供演示。":
      d.id==="seer"||d.id==="spectrum"?"单站布局演示，建筑高度按 15 m 估计，可点击输入图移动发射机。":
      "鼠标移至地图查看像素值。真值图和误差图中的灰色区域为无效像素，计算 RMSE 时已排除。";
    return true;
  }catch(e){if(v===version){status("场景不可用",true);notify(e.message);$("#empty").textContent="请切换样本或检查本地数据";}return false;}
}
function render(id,data,bounds,colors){
  Maps.draw($("#"+id+" canvas"),scene,data,bounds,colors,id==="input");
  const legend=$("#"+id+" + .legend");
  legend.querySelector(".ramp").style.background="linear-gradient(90deg,"+colors.join(",")+")";
  const marks=Array.from({length:5},(_,i)=>{
    const el=document.createElement("span");el.textContent=Number((bounds[0]+(bounds[1]-bounds[0])*i/4).toFixed(1));return el;
  });
  legend.querySelector(".ticks").replaceChildren(...marks);
}
function metrics(){
  const s=result, ref=s?.count>0;
  const rows=[["time","推理耗时",s?.ms,"ms"],["chart","平均路径损耗",s?.mean,"dB"],
    ref?["grid","有效像素",s.count.toLocaleString("en-US"),""]:["wave","最大路径损耗",s?.max,"dB"],
    ref?["target","Masked RMSE",s.rmse,"dB"]:["target","最小路径损耗",s?.min,"dB"]];
  $("#stats").innerHTML=rows.map(([ico,title,val,unit])=>'<div class="metric"><i>'+icon(ico)+'</i><div><small>'+title+'</small><strong>'+
    (typeof val==="number"?val.toFixed(title==="推理耗时"?1:2):val??"—")+'</strong><em>'+unit+'</em></div></div>').join("");
}
async function predict(){
  if(!scene||busy)return;
  invalidate();busy=true;const v=version,index=sample.selectedIndex,key=model.value,d=dataset,src=scene;
  status("正在预测");controls();$("#empty").textContent="正在计算路径损耗…";
  try{
    const query="/"+d.id+"/"+index+"?band="+(band===415?"415":"58");
    const reference=d.id.startsWith("lunar_")?await fetchMap("/api/reference"+query):null;
    if(v!==version)return;
    let pred,ms;
    if(key in d.models){
      const response=await fetchMap("/api/predict"+query+"&model="+key);
      pred=response.values;ms=response.get("Ms");
    }else{
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      if(v!==version)return;
      const start=performance.now();pred=Maps.physical(src,band,key);ms=performance.now()-start;
    }
    if(v!==version)return;
    const ref=reference?.values,err=ref?new Float32Array(ref.length):null;
    if(pred.length!==src.h.length||(ref&&ref.length!==pred.length))throw Error("输入与输出尺寸不匹配");
    let count=0,sum=0,se=0;
    for(let i=0;i<pred.length;i++){
      if(!Number.isFinite(pred[i]))throw Error("模型返回了无效数值");
      sum+=pred[i];
      if(ref){
        err[i]=Math.abs(pred[i]-ref[i]);
        if(Number.isFinite(ref[i])){se+=(pred[i]-ref[i])**2;count++;}
      }
    }
    const [min,max]=Maps.range(pred);
    const low=Math.floor(min/10)*10, high=Math.max(low+20,Math.ceil(max/10)*10);
    result={pred,ref,err,ms,min,max,mean:sum/pred.length,count,rmse:count?Math.sqrt(se/count):null,bounds:[low,high]};
    $("#empty").hidden=true;show("pred");metrics();status("预测完成");
    historyList.unshift({id:d.id,index,model:key,band,x:src.x,y:src.y,time:new Date().toLocaleTimeString("zh-CN"),name:model.selectedOptions[0].text});
    historyList.length=Math.min(30,historyList.length);
  }catch(e){
    if(v===version){status("预测失败",true);$("#empty").textContent="预测失败，请重试或切换模型";notify(e.message);}
  }finally{if(v===version){busy=false;controls();}}
}
function show(view){
  if(!result)return;
  result.view=view;
  for(const btn of all("[data-view]")){
    btn.disabled=btn.dataset.view!=="pred"&&!result.count;
    btn.classList.toggle("active",btn.dataset.view===view);
    btn.setAttribute("aria-pressed",String(btn.dataset.view===view));
    btn.title=btn.disabled?"该场景没有可用的参考真值":"";
  }
  const err=view==="err";
  $("#outputLabel").textContent=err?"绝对误差":view==="ref"?"真实路径损耗":"预测路径损耗";
  render("output",result[view],err?[0,Math.max(1,Math.ceil(Maps.range(result.err)[1]))]:result.bounds,err?Maps.error:Maps.heat);
}
function moveTX(x,y){
  if(!scene||dataset.id.startsWith("lunar_"))return;
  if(scene.city&&scene.h[scene.n*y+x]>0){notify("请选择建筑物外的发射机位置");return;}
  scene.x=x;scene.y=y;invalidate();drawScene();
}
function inspect(canvas,input){
  const tip=document.createElement("div");tip.className="tip";tip.hidden=true;canvas.parentNode.append(tip);
  function point(event){
    const r=canvas.getBoundingClientRect(), n=scene.n;
    return [Math.min(n-1,Math.max(0,Math.floor((event.clientX-r.left)*n/r.width))),Math.min(n-1,Math.max(0,Math.floor((event.clientY-r.top)*n/r.height)))];
  }
  canvas.onpointermove=e=>{
    if(!scene||(!input&&!result))return;
    const [x,y]=point(e),value=(input?scene.h:result[result.view])[scene.n*y+x];
    tip.hidden=false;tip.textContent="("+x+", "+y+")   "+(Number.isFinite(value)?value.toFixed(2)+(input?" m":" dB"):"无效像素");
    tip.style.left=Math.max(4,Math.min(innerWidth-tip.offsetWidth-6,e.clientX+13))+"px";
    tip.style.top=Math.max(4,e.clientY-45)+"px";
  };
  canvas.onpointerleave=()=>tip.hidden=true;
  if(input&&canvas.closest("#input"))canvas.onclick=e=>{if(scene)moveTX(...point(e));};
}
const dialog=$("#dialog"),content=$("#content");
function modal(title,large=false){
  $("#dialog h2").textContent=title;dialog.classList.toggle("large",large);
  content.replaceChildren();dialog.showModal();
}
$("#close").onclick=()=>dialog.close();
dialog.onclick=e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}};
$("#guide").onclick=()=>{
  modal("使用说明");
  content.innerHTML="<b>1　选择输入</b><p>选择数据集、场景样本和频段。TX 坐标以左上角为原点，依次为列和行。演示场景可点击地图移动 TX。</p><b>2　运行预测</b><p>选择与场景兼容的模型，点击运行预测。切换参数会清空旧结果。月面 5.8 GHz 对应 5.775 GHz 仿真频率。耗时仅计算模型前向或物理计算。</p><b>3　查看结果</b><p>路径损耗越大，信号衰减越强。悬停可查看数值，放大按钮可查看细节。真值和误差仅在有标签与掩码时可用。平均值统计整张预测图，Masked RMSE 仅针对当前样本和频段。</p><b>4　导出与本地数据</b><p>PNG 保存当前图层，CSV 保存原始预测矩阵。运行记录仅保留在本页。直接打开 HTML 可使用合成演示。接入 LunarRM、RadioMapSeer 或 SpectrumNet 的步骤见仓库 README。</p>";
};
$("#records").onclick=()=>{
  modal("运行记录");
  if(!historyList.length)content.textContent="本次会话暂无预测记录。";
  for(const r of historyList){
    const d=catalog.find(item=>item.id===r.id);
    const row=document.createElement("div"),box=document.createElement("div"),sub=document.createElement("small"),btn=document.createElement("button");
    row.className="entry";box.textContent=d.label+" · "+d.names[r.index];
    sub.textContent=[r.name,frequency(r.band),r.time].join("　");box.append(sub);
    btn.className="border";btn.textContent="重新运行";btn.onclick=async()=>{
      dialog.close();if(await choose(d,r)){moveTX(r.x,r.y);predict();}
    };
    row.append(box,btn);content.append(row);
  }
};
for(const btn of all("[data-zoom]"))btn.onclick=()=>{
  const id=btn.dataset.zoom,src=$("#"+id+" canvas"),canvas=document.createElement("canvas");
  modal(id==="input"?"输入场景":$("#outputLabel").textContent,true);
  canvas.width=canvas.height=src.width;canvas.getContext("2d").drawImage(src,0,0);
  content.append(canvas);inspect(canvas,id==="input");
};
async function download(format){
  if(!result)return;
  const link=document.createElement("a"),n=scene.n;
  link.download=[dataset.id,dataset.names[sample.selectedIndex],model.value,band+"MHz",format==="csv"?"pred":result.view].join("_")+"."+format;
  if(format==="png"){
    const image=await new Promise(resolve=>$("#output canvas").toBlob(resolve,"image/png"));
    if(!image){notify("图片生成失败，请重试");return;}
    link.href=URL.createObjectURL(image);
  }
  else{
    const lines=[];
    for(let j=0;j<n;j++)lines.push(result.pred.subarray(j*n,(j+1)*n).join(","));
    link.href=URL.createObjectURL(new Blob([lines.join("\n")],{type:"text/csv"}));
  }
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),10000);
}
save.onclick=()=>{$(".drop").hidden=!$(".drop").hidden;save.setAttribute("aria-expanded",String(!$(".drop").hidden));};
document.addEventListener("click",e=>{if(!save.contains(e.target)){$(".drop").hidden=true;save.setAttribute("aria-expanded","false");}});
document.addEventListener("keydown",e=>{if(e.key==="Escape"){$(".drop").hidden=true;save.setAttribute("aria-expanded","false");}});
$("#csv").onclick=()=>download("csv");$("#png").onclick=()=>download("png");
ds.onchange=()=>choose(catalog[ds.selectedIndex]);sample.onchange=loadScene;
function step(by){const len=sample.length;sample.selectedIndex=(sample.selectedIndex+by+len)%len;loadScene();}
$("#prev").onclick=()=>step(-1);$("#next").onclick=()=>step(1);$("#shuffle").onclick=()=>step(1+Math.floor(Math.random()*(sample.length-1)));
model.onchange=()=>{description();changeSetting();};
run.onclick=predict;$("#reset").onclick=()=>choose(catalog[0]);$("#home").onclick=()=>window.scrollTo({top:0,behavior:"smooth"});
for(const btn of all("[data-view]"))btn.onclick=()=>show(btn.dataset.view);
inspect($("#input canvas"),true);inspect($("#output canvas"),false);
async function start(){
  if(location.protocol!=="file:"){
    try{
      const response=await fetch("/api/catalog");if(response.ok)catalog=await response.json();
    }catch{notify("本地服务未连接，已启用离线演示");}
  }
  catalog.push(...demoSets);fill(ds,catalog.map(d=>[d.id,d.label]));
  if(await choose(catalog[0]))predict();
}
start();
