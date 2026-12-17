// Local, explicitly illustrative scenes for visual regression and human review.
const PROJECT={title:'Visual quality study',font:'Geist',bpm:100,dur:36,fps:30,captions:false,palette:{paper:'#f3efe6',ink:'#182c35',accent1:'#257c73',accent2:'#db744d',accent3:'#c6b48d'},motion:{version:3}};
const VQ_TYPES=['browser','app','code','terminal','bar','line','area','donut','photo','screenshot','footage','capture'];
const VQ_CAPTURE_ACTIONS=[];
PROJECT.dur=VQ_TYPES.length*3;const SS=VQ_TYPES.map((_,i)=>i*3),VO=[];
function setup(V){
  V.kit.ui('browser',{type:'browser',title:'Atlas · minh họa',url:'atlas.example',heading:'Ít thao tác. Rõ tiến độ.',body:'Một không gian để cả nhóm cùng hiểu công việc.',detail:'Tập trung vào điều cần làm tiếp theo.'});
  V.kit.ui('app',{type:'app',title:'Nhóm thiết kế',heading:'Từ ý tưởng đến kết quả',sections:[{heading:'01 · Giao việc',body:'Mỗi việc có người phụ trách.'},{heading:'02 · Theo dõi',body:'Cập nhật tiến độ ở một nơi.'}]});
  V.kit.ui('code',{type:'code',title:'Ví dụ minh họa',lines:['const task = createTask({','  title: "Thiết kế trang chủ",','  owner: "Nhóm sản phẩm"', '});','review(task);']});
  V.kit.ui('terminal',{type:'terminal',title:'Minh họa thao tác',lines:['npm install example-tool','npm run example'],result:'Ví dụ đã sẵn sàng để kiểm tra.'});
  const data=[{label:'Phương án A',value:42},{label:'Phương án B',value:28},{label:'Phương án C',value:16}];
  for(const type of ['bar','line','area','donut'])V.chart(type,{type,orientation:type==='bar'?'horizontal':undefined,data,unit:'đơn vị minh họa',source:'Dữ liệu demo',takeaway:type==='bar'?'Cần ít tài nguyên hơn':type==='donut'?'Mỗi phần đóng góp khác nhau':'Thấy diễn tiến qua từng mốc',emphasis:[1]});
  V.image('photo','media/photo.png');V.image('screenshot','media/screenshot.png');V.video('footage','media/footage.webm');V.video('capture','media/capture.webm');
}
function drawQuality(type,t){
  bg(PROJECT.palette.paper);const short=Math.min(W,H),x=W*.06,y=H*.12,w=W*.88,h=H*.68,p=Math.max(0,Math.min(1,t/.65));
  if(['browser','app','code','terminal'].includes(type))V.kit.drawUI(type,{x,y,w,h,progress:p,...(['code','terminal'].includes(type)?{focus:{line:1,progress:p},callout:{text:'Nhìn vào bước đang thực hiện',side:'bottom'}}:{})});
  else if(['bar','line','area','donut'].includes(type))V.drawChart(type,{x,y,w,h,progress:p});
  else V.kit.drawMedia(type,{kind:['footage','capture'].includes(type)?'video':'image',role:type==='screenshot'?'screenshot':type==='capture'?'screen-recording':'photo',x,y,w,h,t,in:0,out:3,loop:false,fit:type==='photo'?'cover':'contain',treatment:'editorial',motion:type==='photo'?'gentle':'none',progress:t/3,actions:type==='capture'?VQ_CAPTURE_ACTIONS:[],title:type==='photo'?'Giữ rõ chủ thể trong mọi khung hình':type==='screenshot'?'Xem chi tiết ở đúng tỉ lệ':'Thao tác thật, khớp từng thời điểm',credit:'Tài nguyên kiểm thử local',focalRect:type==='photo'?{x:.28,y:.15,w:.4,h:.7}:null});
  txt('MOTION STUDY · '+type.toUpperCase(),W*.06,H*.06,short*.02,PROJECT.palette.accent1,1,600,'left');
  txt('Nội dung và dữ liệu minh họa',W*.06,H*.9,short*.024,PROJECT.palette.ink,1,400,'left');
}
const SCENES=VQ_TYPES.map(type=>({dur:3,engines:[['browser','app','code','terminal'].includes(type)?'html':['bar','line','area','donut'].includes(type)?'d3':['footage','capture'].includes(type)?'video':'image'],draw:t=>drawQuality(type,t)}));
function score(K){}
