// Local, silent showcase for the four scene engines; the footage is generated on install.
const PROJECT={title:'Scene Engines — HTML, footage, dữ liệu và vector',font:'Geist',dur:8,fps:30,bpm:100,captions:false,
  palette:{paper:'#eef2f6',ink:'#152238',accent1:'#1c7f8a',accent2:'#d9764a'},motion:{version:3,hud:'none',captions:false},
  renderPlans:[{engines:['html']},{engines:['video']},{engines:['d3']},{engines:['lottie']}]};
const SS=[0,2,4,6],VO=[];
function heading(kicker,title,sub){
  txt(kicker,W*.07,H*.1,H*.018,'#1c7f8a',1,700,'left');
  txt(title,W*.07,H*.175,fit(title,H*.05,W*.86,700),'#152238',1,700,'left');
  txt(sub,W*.07,H*.24,H*.019,'#516480',1,400,'left');
}
function setup(V){
  V.html('ui',{width:760,height:420,
    html:'<main><section class="card"><h2>Bảng điều khiển</h2><p>Bố cục dựng bằng HTML và CSS thật.</p></section>'
      +'<section class="card"><h2>Trạng thái</h2><ul><li>Kịch bản đã khóa</li><li>Giọng đọc đã đo</li><li>Xuất MP4</li></ul></section></main>',
    css:'main{display:grid;grid-template-columns:1fr 1fr;gap:22px;width:760px;height:420px;padding:26px;box-sizing:border-box;'
      +'background:#ffffff;color:#152238;font-family:inherit}'
      +'.card{background:#f4f7fa;border:1px solid #d5dfe8;border-radius:14px;padding:20px}'
      +'h2{margin:0 0 10px;font-size:26px}'
      +'p,li{font-size:17px;line-height:1.5;margin:0;color:#516480}'
      +'ul{margin:0;padding-left:20px}'});
  V.video('clip','media/demo.mp4');
  V.chart('bars',{type:'bar',data:[{label:'Cảnh 1',value:32},{label:'Cảnh 2',value:-14},{label:'Cảnh 3',value:48},{label:'Cảnh 4',value:21}],colors:['#1c7f8a','#d9764a','#1c7f8a','#d9764a'],fontSize:15,textColor:'#516480'});
  V.lottie('mark',{v:'5.9.0',fr:30,ip:0,op:60,w:200,h:200,layers:[{ddd:0,ind:1,ty:4,nm:'plate',sr:1,
    ks:{o:{a:0,k:100},r:{a:1,k:[{t:0,s:[0],e:[90],i:{x:[0.667],y:[1]},o:{x:[0.333],y:[0]}},{t:60,s:[90]}]},
      p:{a:0,k:[100,100,0]},a:{a:0,k:[0,0,0]},s:{a:0,k:[100,100,100]}},ao:0,
    shapes:[{ty:'gr',it:[{ty:'rc',d:1,s:{a:0,k:[120,54]},p:{a:0,k:[0,0]},r:{a:0,k:0}},
      {ty:'fl',c:{a:0,k:[0.11,0.5,0.54,1]},o:{a:0,k:100}},
      {ty:'tr',p:{a:0,k:[0,0]},a:{a:0,k:[0,0]},s:{a:0,k:[100,100]},r:{a:0,k:0},o:{a:0,k:100}}]}],ip:0,op:60,st:0,bm:0}]});
}
function s1(t){
  bg('#eef2f6');heading('01 / HTML & CSS','Giao diện dựng bằng mã thật','Lưới, chữ và màu đều là CSS — không phải ảnh dán vào.');
  const p=Math.min(1,t/.9);V.drawHTML('ui',{x:W*.07,y:H*.34,w:W*.86,h:H*.5,alpha:p});
}
function s2(t){
  bg('#eef2f6');heading('02 / FOOTAGE','Cảnh quay cục bộ được ghép đúng nhịp','Khung hình lấy từ tệp trong dự án, cắt và tua chính xác theo thời gian.');
  V.drawVideo('clip',{t,x:W*.07,y:H*.34,w:W*.86,h:H*.5,fit:'cover'});
}
function s3(t){
  bg('#eef2f6');heading('03 / DỮ LIỆU','Biểu đồ vẽ từ số liệu minh họa','Cột âm và dương cùng một trục — số liệu mẫu, không phải số liệu sản phẩm.');
  V.drawChart('bars',{x:W*.07,y:H*.34,w:W*.86,h:H*.5,progress:Math.min(1,t/1.1),fontSize:15,textColor:'#516480'});
}
function s4(t){
  bg('#eef2f6');heading('04 / VECTOR','Hoạt hình vector tự chứa','Tệp Lottie chạy theo thời gian của cảnh, không dùng tài nguyên ngoài.');
  V.drawLottie('mark',{t,x:W*.32,y:H*.36,w:W*.36,h:H*.46});
}
const SCENES=[{dur:2,draw:s1},{dur:2,draw:s2},{dur:2,draw:s3},{dur:2,draw:s4}];
function score(K){}
