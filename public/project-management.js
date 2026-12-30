import {ProjectOrder} from './project-order.js';

export class ProjectManagement {
  constructor(projects,order,deviceId,hasSavedOrder=false) {
    this.projects=projects;this.deviceId=deviceId;
    this.enabled=new Set(projects.filter(project=>!project.hidden).map(project=>project.id));
    this.initiallyEnabled=new Set(this.enabled);
    this.order=new ProjectOrder();
    this.order.devices=new Map([...order.devices].map(([device,ids])=>[device,ids.slice()]));
    this.initialOrder=hasSavedOrder ? this.rows().map(project=>project.id) : null;
  }
  rows(){return this.order.arrange(this.projects.filter(project=>project.deviceId===this.deviceId),this.deviceId);}
  move(id,index){return this.order.move(this.rows(),id,index,this.deviceId);}
  setEnabled(id,enabled){if(enabled)this.enabled.add(id);else this.enabled.delete(id);}
  settings() {
    const rows=this.rows();
    const order=rows.map(project=>project.id);
    const orderChanged=!this.initialOrder || order.some((id,index)=>id!==this.initialOrder[index]);
    const visibilityChanges=rows.filter(project=>this.enabled.has(project.id)!==this.initiallyEnabled.has(project.id))
      .map(project=>({id:project.id,hidden:!this.enabled.has(project.id)}));
    return {deviceId:this.deviceId,...(orderChanged ? {projectOrder:order} : {}),visibilityChanges};
  }
}
