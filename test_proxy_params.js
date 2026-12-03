const proxy_url1 = "https://pre-visor.grafcan.es/api/v1.0/proxy/?p1=https%3A%2F%2Fidecan2.grafcan.es%2FServicioWMS%2FVegetacion&MODE=LEGEND&LAYERS=VREAL_02%20VPOT_02";

const target2 = "https://idecan2.grafcan.es/ServicioWMS/Vegetacion?MODE=LEGEND&LAYERS=VREAL_02%20VPOT_02";
const proxy_url2 = "https://pre-visor.grafcan.es/api/v1.0/proxy/?p1=" + encodeURIComponent(target2);

fetch(proxy_url1).then(r => r.text()).then(t => console.log('PROXY WITH APPENDED PARAMS LENGTH:', t.length, t.substring(t.indexOf('<BODY'), 300)));
fetch(proxy_url2).then(r => r.text()).then(t => console.log('PROXY WITH IN-P1 PARAMS LENGTH:', t.length, t.substring(0, 100)));
