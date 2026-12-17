// Local, silent craft showcase; chart figures are explicitly sample data.
const PROJECT={title:'Visual Kit — ánh sáng, vật thể và dữ liệu',font:'Geist',dur:12,fps:30,bpm:100,captions:false,
  palette:{paper:'#edf1f4',ink:'#172b40',accent1:'#187d86',accent2:'#db784e'},motion:{version:3,hud:'none',captions:false},
  renderPlans:[{engines:['three','canvas2d']},{engines:['three','canvas2d']},{engines:['canvas2d']},{engines:['canvas2d']}]};
const SS=[0,3,6,9],VO=[];
function kitType(kicker,title,sub){
  txt(kicker,W*.07,H*.105,H*.018,'#187d86',1,700,'left');
  txt(title,W*.07,H*.18,fit(title,H*.052,W*.85,700),'#172b40',1,700,'left');
  txt(sub,W*.07,H*.245,H*.02,'#526477',1,400,'left');
}
function s1(t){
  bg('#edf1f4');const k=V.kit,s=k.studio('semiconductors',{span:4.4,target:[0,.15,0],cameraPosition:[4,5,6],shadowSize:1024});
  const board=k.chip('gpu',{variant:'gpu',scale:1.35});s.scene.add(k.ground('semiconductor-floor',{shadowOnly:true}),board);
  board.rotation.y=-.2+Math.sin(t*.5)*.08;board.userData.parts.fanLeft.rotation.y=t*.9;board.userData.parts.fanRight.rotation.y=-t*.9;
  k.render(s,{x:W*.21,y:H*.3,w:W*.75,h:H*.65});
  kitType('01 / VẬT LIỆU & ÁNH SÁNG','Chi tiết tạo nên chiều sâu','Vỏ vát cạnh · kim loại nhám · bóng đổ thật');
  txt('GPU / PROCEDURAL',W*.07,H*.78,H*.021,'#172b40',1,700,'left');
  txt('Màu và vật liệu tùy biến',W*.07,H*.83,H*.018,'#526477',1,400,'left');
}
function s2(t){
  bg('#edf1f4');const k=V.kit,s=k.studio('devices',{span:4.8,target:[0,1,0],cameraPosition:[4,3.4,7]});
  const phone=k.phone('phone',{position:[-1.65,0,0]}),servers=k.servers('servers',{position:[1.15,0,0],count:2});
  phone.rotation.y=-.18;servers.rotation.y=-.12;s.scene.add(k.ground('device-floor',{shadowOnly:true}),phone,servers);
  k.render(s,{x:W*.1,y:H*.31,w:W*.8,h:H*.63});
  kitType('02 / VẬT THỂ DÙNG LẠI','Từ thiết bị đến hạ tầng','Màn hình nhiều lớp · khay máy chủ · đèn trạng thái');
}
function s3(t){
  bg('#edf1f4');const k=V.kit,p=Math.min(1,t/1.1);
  kitType('03 / DỮ LIỆU & LUỒNG','Thông tin có cấu trúc','Dữ liệu minh họa — không phải số liệu sản phẩm');
  const a=[{label:'A',value:24},{label:'B',value:-12},{label:'C',value:38},{label:'D',value:19}];
  k.bars({x:W*.05,y:H*.35,w:W*.43,h:H*.42,data:a,title:'So sánh',progress:p});
  k.lineChart({x:W*.52,y:H*.35,w:W*.43,h:H*.42,data:a,title:'Diễn biến',progress:p});
  k.flow({x:W*.12,y:H*.81,w:W*.76,h:H*.15,nodes:[{id:'a',label:'Đầu vào',x:0,y:.5},{id:'b',label:'Xử lý',x:.5,y:.5},{id:'c',label:'Kết quả',x:1,y:.5}],edges:[{from:'a',to:'b'},{from:'b',to:'c'}],packet:(t*.5)%1,progress:p});
}
function s4(t){
  bg('#edf1f4');const k=V.kit,p=Math.min(1,t/1.1);
  kitType('04 / GIAO DIỆN & TƯƠNG TÁC','Một hệ thống, nhiều cách kể','Cửa sổ ứng dụng · terminal · bảng thông tin');
  k.window({x:W*.06,y:H*.37,w:W*.42,h:H*.51,title:'Workspace / Tổng quan',lines:['Dự án mới','Thiết kế theo brief','Dữ liệu và lời kể đồng bộ','Xem trước từng cảnh'],progress:p});
  k.terminal({x:W*.52,y:H*.37,w:W*.42,h:H*.24,title:'Build / local',lines:['const stage = kit.studio("hero");','stage.scene.add(phone, servers);','kit.render(stage);'],progress:p});
  k.panel({x:W*.52,y:H*.65,w:W*.42,h:H*.23,title:'Thuộc tính thiết kế',rows:[{label:'Bảng màu',value:'Theo dự án'},{label:'Vật liệu',value:'Tùy biến'},{label:'Đồng hồ',value:'Timeline'}]});
  k.connector({from:[W*.48,H*.625],to:[W*.52,H*.625],packet:(t*.5)%1,width:2,head:8});
}
const SCENES=[{dur:3,draw:s1},{dur:3,draw:s2},{dur:3,draw:s3},{dur:3,draw:s4}];
function score(K){}
