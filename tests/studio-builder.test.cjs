const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require(process.env.FK_PLAYWRIGHT || 'playwright');
const file=path.join(process.env.FK_EXTENSION || path.resolve(__dirname,'../extension'),'studio-builder.js');
require(file);
const origin='https://dev-test.service-now.com';
const first='a'.repeat(32),second='b'.repeat(32);
const editor=id=>origin+'/$flow-designer.do?sysparm_nostack=true#/flow-designer/'+id;
const shell=id=>origin+'/now/workflow-studio/builder%3Ftable%3Dsys_hub_flow%26sysId%3D'+id+'%26';
const log={operation:'append_log',message:'P1 incident · 한글 🟢 & "test"'};
const condition={...log,operation:'append_if_log',priority:1};
const build={...condition,operation:'build_incident',priority:2};
const create={...build,operation:'create_incident',flow_name:'Test incident',application:'OVH HOODI'};

// Small, stateful Studio fixture. Fields are unmounted on Done so the message
// can only be verified by reopening the editor and reading the committed value.
function mount({name='Source',active=false,incident=false,ambiguous=false,wrongPill=false,lose=false,modified=false,afterWrite,loading=false,batch=false}={}) {
  document.body.innerHTML='<input id="header-title-input"><div id="status"></div><main id="app-floweditor">'+
    '<section class="trigger-section"><button id="flow_trigger_add_toggle">+</button><a href="#" id="flow_trigger_text_toggle">Add a trigger</a></section>'+
    '<div class="instance-type-new new-component-last"><button id="flow_action_btnToggleAction">Add</button></div></main>';
  document.querySelector('#header-title-input').value=name;
  document.querySelector('#status').textContent=active?'Active Status: Published':modified?'Inactive Status: Modified':'Inactive Status: Draft';
  const write=()=>{
    if(!afterWrite) return;
    const status=document.querySelector('#status');
    status.textContent=afterWrite;
    if(afterWrite==='Inactive Status: Modified') {
      setTimeout(()=>{status.textContent='Inactive Saving... Status: Modified';},80);
      setTimeout(()=>{status.textContent='Inactive Status: Draft';},250);
    }
  };
  if(active) document.querySelector('.trigger-section').append('Inactive Status: Draft');
  const canvas=document.querySelector('main'),tail=canvas.lastElementChild,trigger=canvas.firstElementChild;
  const events=window.events=[];
  const add=(parent,html)=>{
    const div=document.createElement('div');parent.append(div);div.innerHTML=html;return div;
  };
  function select2(root,id,labels,done) {
    const box=add(root,'<a class="select2-choice"><span class="select2-chosen">Choose</span></a>');
    box.id=id;
    if(loading) {
      box.className='select2-container-disabled';
      const proxy=document.createElement('input');proxy.className='select2-focusser';proxy.disabled=true;
      box.append(proxy);
      setTimeout(()=>{box.className='select2-container';proxy.disabled=false;},400);
    }
    box.firstChild.onmousedown=()=>{
      if(box.querySelector(':disabled')) return;
      const popup=add(document.body,'<input class="select2-input">');
      popup.className='select2-drop-active';
      const show=()=>{
        for(const label of labels) {
          const row=add(popup,'<span class="select2-result-label"></span>');
          row.className='select2-result-selectable';row.firstChild.textContent=label;
          row.firstChild.onmouseup=()=>{
            box.querySelector('span').textContent=label;popup.remove();done(label);
          };
        }
      };
      if(id==='s2id_condition') show();
      else popup.firstChild.oninput=()=>{if(popup.firstChild.value==='incident') show();};
    };
  }
  function created() {
    trigger.innerHTML='<div class="componentInstance"><a id="flow_trigger_expand_form">Incident Created</a></div>';
  }
  if(incident) created();
  else trigger.firstChild.onclick=()=>{
    trigger.innerHTML='<button class="button-left" aria-label="Category Record: Created">Created</button>';
    trigger.firstChild.onclick=()=>{
      write();
      trigger.innerHTML='<button id="flow_trigger_btn_done" disabled>Done</button>';
      select2(trigger,'s2id_flow_trigger_table_label',['Other [incident_task]','Incident [incident]'],label=>{
        trigger.firstChild.disabled=false;trigger.firstChild.onclick=()=>{events.push(label);created();};
      });
    };
  };
  // Mock the read-only Table API independently of the extension's isolated world.
  const savedSteps=[],definition='e'.repeat(32),custom='QA Format Text',lookup='Look Up Record',notify='Notify user';
  const labels={number:'Number',caller_id:'Caller',assigned_to:'Assigned to',active:'Active',sys_created_on:'Created',short_description:'Short description'};
  const types={number:'string',caller_id:'reference',assigned_to:'reference',active:'boolean',sys_created_on:'glide_date_time',short_description:'string'};
  if(batch) {window.g_scope='QA';window.g_user={userID:'qa',hasRoleExactly:name=>name==='flow_designer_scripting'};}
  const lookupId='1'.repeat(32),notifyId='3'.repeat(32);
  if(batch) window.fetch=async input=>{
    const url=new URL(input);
    const table=url.pathname.split('/').at(-1);
    const query=url.searchParams.get('sysparm_query'),model=query.split('^')[0].split('=')[1];
    if(table==='sys_hub_trigger_instance_v2') return Response.json({result:trigger.querySelector('#flow_trigger_expand_form')?
      [{flow:model,trigger_definition:{value:'created',display_value:'Record Created'},trigger_inputs:'[{"name":"table","value":"incident"}]'}]:[]});
    if(table==='sys_dictionary') {
      const element=query.split('^')[1].slice(8),internal_type=types[element];
      return Response.json({result:internal_type?[{name:model,element,column_label:labels[element],internal_type,
        reference:internal_type==='reference'?'sys_user':'',sys_updated_on:'1'}]:[]});
    }
    if(table==='sys_hub_action_type_definition') return Response.json({result:[
      {sys_id:definition,name:custom,sys_scope:{value:'x_qa',display_value:'QA Spoke'},active:'true',state:'published',sys_updated_on:'1'},
      ...[lookup,'Look Up Records',notify].map((name,i)=>({name,sys_id:String(i+1).repeat(32),sys_scope:'Global',state:'published'}))
    ].filter(row=>{
      const query=url.searchParams.get('sysparm_query').split('^')[0];
      return query.startsWith('sys_id=')?row.sys_id===query.slice(7):
        !query.startsWith('nameLIKE') || row.name.toLowerCase().includes(query.slice(8).toLowerCase());
    })});
    if(['sys_hub_action_input','sys_hub_action_output'].includes(table)) {
      if([lookupId,notifyId].includes(model)) {
        const fields=table.endsWith('input') ? model===lookupId?
          [['table','table_name'],['conditions','condition'],['order_by','string'],['direction','choice'],['fail_if_not_found','boolean']]:
          [['recipient','reference','sys_user']]:model===lookupId?[['Record','reference','incident']]:[];
        return Response.json({result:fields.map(([element,internal_type,reference])=>({model,element,internal_type,
          reference,mandatory:'true',choices:element==='direction'?['asc','desc']:[]}))});
      }
      const result=(table.endsWith('input')?[['subject','string'],['enabled','boolean'],['count','integer'],['table','table_name']]:
        [['summary','string']]).map(([element,internal_type])=>({model:url.searchParams.get('sysparm_query').split('^')[0].slice(6),element,internal_type,mandatory:'true'}));
      return Response.json({result});
    }
    const flow=url.searchParams.get('sysparm_query').split('^')[0].split('=')[1];
    const result=savedSteps.filter(s=>table==='sys_hub_flow_component' || table===s.sys_class_name)
      .map((s,i)=>({...s,flow,order:savedSteps.indexOf(s)+1}));
    return Response.json({result});
  };
  function pick(parent,onChoose) {
    const picker=add(document.body,'');
    function option(i,label,type) {
      let col=picker.querySelector('#pill-results-col-'+i);
      if(!col) {col=add(picker,'');col.id='pill-results-col-'+i;}
      const item=add(col,'<li><span class="var-name"></span><span class="var-type"></span></li>').firstChild;
      item.firstChild.textContent=label;item.lastChild.textContent=type || '';
      return item;
    }
    const source=savedSteps.findLast(s=>s.action_type?.value===lookup);
    for(const [origin,prefix] of [['Trigger - Record Created','trigger.current'],
      ...(source?[[(savedSteps.indexOf(source)+1)+' - '+lookup,source.ui_id+'.Record']]:[])]) {
      option(0,origin).onclick=()=>{
        const arrow=add(option(1,'Incident Record'),'<span class="icon-chevron-right-circle">open</span>').firstChild;
        arrow.onclick=()=>{
          for(const key of ['caller_id','number','assigned_to']) option(2,labels[key],key==='number'?'String':'Reference').onclick=()=>{
            const token='{{'+prefix+'.'+key+'}}';
            const pill=add(parent,'<button aria-label="Delete pill: QA">x</button>').firstChild;
            pill.dataset.pillvalue=token;picker.remove();onChoose(token);
          };
        };
      };
    }
  }
  function pillBox(parent,cb) {
    const box=add(parent,'<button aria-label="Data Pill Picker for value">Select</button>');
    box.className='form-element';box.firstChild.onclick=()=>pick(box,cb);
    return box;
  }
  function lookupForm(form,values) {
    const table=add(form,'');table.id='table';
    select2(table,'table-choice',['Incident [incident]'],()=>values.table='incident');
    table.firstChild.className='select2-container';
    if(batch==='native') {
      const group=add(form,'<now-predicate-builder-wrapper></now-predicate-builder-wrapper>');
      group.className='form-element conditions';
      const root=group.firstChild.attachShadow({mode:'open'});
      const row=document.createElement('now-condition-builder-row');
      root.append(row);
      const inner=row.attachShadow({mode:'open'});
      const open=add(inner,'<button aria-label="Enter a Field value">Field</button>').firstChild;
      open.onclick=()=>{
        const menu=add(document.body,'<li class="sn-dot-walk-panel-item" role="option">Active</li>');
        menu.firstChild.onclick=()=>{
          menu.remove();open.setAttribute('aria-label','Field has Active value');
          const controls=add(inner,'<button aria-label="Select operator">is</button>');
          setTimeout(()=>{
            controls.innerHTML+='<button style="width:48px" aria-label="Select a value"></button>';
            const choose=controls.lastChild;
            choose.onclick=()=>{
              choose.setAttribute('aria-expanded','true');
              const list=add(document.body,'<div role="option" class="now-dropdown-list-item">true</div>');
              list.firstChild.onclick=()=>{
                list.remove();choose.textContent='true';values.conditions='active=true';
                add(inner,'<button aria-label="Remove Active is true">Remove</button>');
              };
            };
          },100);
        };
      };
      const box=add(form,'<select hidden><option></option><option value="string:sys_created_on">Created</option></select>');
      box.id='sort_column';
      select2(box,'s2id_condition',['Created'],()=>{box.firstChild.value='string:sys_created_on';values.sort_column='sys_created_on';});
      box.lastChild.className='select2-container';
      return;
    }
    const filter=add(form,'<button>AND</button>');filter.id='conditions';
    const all=[];
    filter.firstChild.onclick=()=>{
      const row=add(filter,'<select aria-label="Field"><option value="caller_id">Caller</option><option value="active">Active</option>'+
        '<option value="number">Number</option></select><select aria-label="Operator"><option>=</option><option>!=</option></select>'+
        '<select aria-label="Value"><option>false</option><option>true</option></select>');
      row.className='condition-row';
      let selected;
      pillBox(row,v=>selected=v);
      all.push(()=>row.children[0].value+row.children[1].value+(selected || row.children[2].value));
    };
    filter.firstChild.click();
    Object.defineProperty(values,'conditions',{enumerable:true,get:()=>all.map(f=>f()).join('^')});
    const order=add(form,'<input id="order_by">').firstChild;
    order.onchange=()=>values.order_by=order.value;
    const direction=add(form,'<select hidden id="direction"><option>asc</option><option>desc</option></select>');
    select2(direction,'s2id_condition',['asc','desc'],v=>{values.direction=v;direction.firstChild.value=v;});
    direction.lastChild.className='select2-container';
    const fail=add(form,'<input id="fail_if_not_found" type="checkbox" checked>').firstChild;
    fail.onchange=()=>values.fail_if_not_found=fail.checked;
  }
  function drop(container,label,handler) {
    const wrapper=add(container,'<div class="action-drop-target"><div class="addInstanceBtn">'+
      '<a role="button" data-isdroppable="true">+</a></div></div>');
    wrapper.className='drop-target-wrapper';
    wrapper.querySelector('a').setAttribute('aria-label','Add Action, Flow Logic, or Subflow '+label);
    wrapper.querySelector('a').onclick=()=>{
      const row=add(container,'');row.className='instance-type-new active';menu(row,true);
    };
    wrapper.firstChild.ondragover=e=>e.preventDefault();
    wrapper.firstChild.ondrop=e=>{e.preventDefault();handler();};
  }
  const action=(logic,child,kind=logic?'If':'Log')=>{
    write();
    const index=canvas.querySelectorAll('.actionContainer').length;
    const container=document.createElement('div');tail.before(container);
    container.className='actionContainer'+(logic?' flowlogic-type if-type':'');
    container.setAttribute('data-position-depth','componentInstance_'+index+'_'+(child?2:1));
    const card=add(container,'<a href="#"></a>');card.className='componentInstance instance-type-'+(logic?'flowlogic':'action');
    const header=card.firstChild;header.id='flow_action_'+index+'_expand_form';
    const id='row'+index;
    const record={ui_id:id,parent_ui_id:child?savedSteps.at(-1)?.ui_id || '':'',values:'[]',comment:'',
      sys_class_name:logic?'sys_hub_flow_logic_instance_v2':'sys_hub_action_instance_v2',
      [logic?'logic_definition':'action_type']:{value:kind,display_value:kind}};
    if(batch) {
      card.id=id+'_actionUiUId';savedSteps.push(record);
      const remove=add(card,'<button>Delete</button>').firstChild;
      remove.setAttribute('aria-label',logic?'Delete Flow Logic':'Delete Action');
      remove.onclick=()=>{savedSteps.splice(savedSteps.indexOf(record),1);container.remove();events.push('removed');};
      if(logic) card.dataset.flowLogicType=kind;
      if(kind==='End Flow') {
        record.parent_ui_id=savedSteps[index-1].parent_ui_id;
        header.textContent=kind;events.push(kind);return;
      }
      if(!logic) {
        const handle=add(card,'Move');handle.className='action-drag-source';handle.draggable=true;
        handle.id='flow_action_'+index+'_'+id+'ActionDragSource';
        handle.ondragstart=()=>{window.dragged={container,record};};
      }
    }
    const nested=logic && child && savedSteps.at(-2)?.action_type?.value===notify;
    if(nested) {
      const recipient=savedSteps.at(-2),row=document.getElementById(recipient.ui_id+'_actionUiUId').closest('.actionContainer');
      savedSteps.splice(index-1,2,record,recipient);
      record.parent_ui_id=recipient.parent_ui_id;row.before(container);
      const link=row.querySelector('[id$="_expand_form"]');
      link.id='flow_action_'+index+'_expand_form';
      link.setAttribute('aria-label',link.getAttribute('aria-label').replace(/Action \d+/,'Action '+(index+1)));
      container.dataset.positionDepth='componentInstance_'+(index-1)+'_2';
      header.id='flow_action_'+(index-1)+'_expand_form';
      header.textContent='If';
    }
    if(kind===lookup || kind===notify) {
      if(kind===lookup) record['action_type_parent.internal_name']='look_up_record';
      record.action_type_parent={value:kind===lookup?lookupId:notifyId,display_value:kind};
      const label=' Action '+(index+1)+' - Global - '+kind;
      header.textContent=kind;header.setAttribute('aria-label','Collapse'+label);
      const form=add(card,''),values={};
      if(kind===lookup) lookupForm(form,values);
      else pillBox(form,v=>values.recipient=v).id='recipient';
      add(form,'<button id="flow_action_btnDone">Done</button>').firstChild.onclick=()=>{
        record.values=JSON.stringify(Object.entries(values).map(([name,value])=>({name,value,
          parameter:{type:name==='table'?'table_name':name==='recipient'?'reference':'string'}})));
        if(kind===notify) {
          const subject={name:'subject',value:'',parameter:{type:'string',scriptable:true}};
          const params=JSON.parse(record.values);
          params.push(subject);record.values=JSON.stringify(params);
          header.onclick=e=>{
            e.preventDefault();
            const box=add(card,'<input id="subject"><button aria-label="Script for Subject">Script</button>');
            box.className='form-element';
            if(subject.scriptActive) {
              box.lastChild.textContent='Remove Script';box.lastChild.setAttribute('aria-label','Remove Script');
              box.lastChild.onclick=()=>{box.innerHTML='<input id="subject">';};
            } else box.lastChild.onclick=()=>{box.innerHTML='<textarea aria-label="Script"></textarea>';};
            const done=add(card,'<button id="flow_action_btnDone">Done</button>');
            done.firstChild.onclick=()=>{
              if(box.firstChild.tagName==='TEXTAREA') {subject.scriptActive=true;subject.script=box.firstChild.value;}
              else {delete subject.scriptActive;delete subject.script;}
              events.push('subject');record.values=JSON.stringify(params);box.remove();done.remove();
            };
          };
        }
        events.push({...values});form.remove();header.setAttribute('aria-label','Expand'+label);
      };
      return;
    }
    if(kind===custom) {
      const label=' Action '+(index+1)+' - QA Spoke - '+custom;
      header.textContent=custom;header.setAttribute('aria-label','Collapse'+label);
      record.action_type_parent={value:definition,display_value:custom};
      const form=add(card,'<input id="subject"><input type="checkbox" id="enabled"><input type="number" id="count">'+
        '<div id="table"></div><button id="flow_action_btnDone">Done</button>');
      let selected='';
      select2(form.querySelector('#table'),'table-choice',['Incident [incident]'],v=>selected='incident');
      form.querySelector('#table-choice').className='select2-container';
      form.lastChild.onclick=()=>{
        const values=[['table',selected,'table_name'],['subject',form.querySelector('#subject').value,'string'],
          ['enabled',String(form.querySelector('#enabled').checked),'boolean'],['count',form.querySelector('#count').value,'integer']];
        record.values=JSON.stringify(values.map(([name,value,type])=>({name,value,parameter:{type}})));
        events.push(values.map(a=>a[1]));form.remove();header.setAttribute('aria-label','Expand'+label);
      };
      return;
    }
    if(!logic) {
      const label=' Action '+(index+1)+' - Global - Log';
      let saved='',first=true;
      header.textContent='Log info';
      const open=()=>{
        header.setAttribute('aria-label','Collapse'+label);
        const form=add(card,'<div id="log_message" contenteditable="true" role="textbox" style="min-height:24px"></div>'+
          '<button id="flow_action_btnDone">Done</button>');
        const input=form.firstChild;
        input.textContent=saved;
        if(loading && !saved) {
          input.dataset.slateEditor='true';
          input.innerHTML='<p><span data-slate-zero-width="n">\ufeff<br></span></p>';
          input.onpaste=e=>{
            e.preventDefault();
            if(e.clipboardData.types.join()!=='text/plain' || !input.contains(getSelection().anchorNode)) return;
            const value=e.clipboardData.getData('text/plain');
            setTimeout(()=>{input.textContent=saved=value;},50);
          };
        } else input.oninput=()=>{if(!lose) saved=input.textContent;};
        form.lastChild.onclick=()=>{
          if(first) events.push([child?'child':'root',saved]);
          record.values=JSON.stringify([{name:'message',value:saved,parameter:{type:'string',mandatory:true}}]);
          first=false;form.remove();header.setAttribute('aria-label','Expand'+label);
        };
      };
      header.onclick=e=>{e.preventDefault();open();};
      if(loading) header.setAttribute('aria-label','Expand'+label);
      else open();
      return;
    }
    header.textContent='If';
    const form=add(card,'<input id="condition_name"><button id="string_col1">Pill</button>'+
      '<div id="conditions"><div class="colselect"><select><option value="=">is</option></select></div>'+
      '<select hidden><option value="1">1</option><option value="2">2</option></select></div>'+
      '<button id="flow_action_btnDone">Done</button>');
    form.querySelector('#string_col1').onclick=()=>{
      if(!nested && savedSteps.at(-2)?.action_type?.value===lookup) {
        pick(form,token=>{
          form.dataset.token=token;
          form.querySelector('select').add(new Option('is not empty','ISNOTEMPTY'));
        });
        return;
      }
      const picker=add(document.body,'');
      function item(column,label) {
        const list=add(picker,'<li><span class="var-name"></span></li>');list.id='pill-results-col-'+column;
        list.querySelector('span').textContent=label;return list.firstChild;
      }
      item(0,'Trigger - Record Created').onclick=()=>{
        const arrow=document.createElement('span');arrow.textContent='>';arrow.className='icon-chevron-right-circle';
        item(1,'Incident Record').append(arrow);
        arrow.onclick=()=>{item(2,'Priority').onclick=()=>{
          picker.remove();
          const pill=add(form,loading?'<input type="button" class="delete_pill" value="Delete">':'<button>Delete</button>').firstChild;
          pill.setAttribute('aria-label','Delete pill: Trigger - Record Created➛Incident Record➛'+(wrongPill?'Impact':'Priority'));
          select2(form,'s2id_condition',['1 - Critical','2 - High'],label=>form.querySelector('select[hidden]').value=label[0]);
        };};
      };
    };
    form.querySelector('#flow_action_btnDone').onclick=()=>{
      header.textContent=kind+' '+form.firstChild.value;
      record.condition='{{trigger.current.priority}}='+form.querySelector('select[hidden]').value;
      if(form.dataset.token) record.condition=form.dataset.token+form.querySelector('select').value;
      events.push(['If',...Array.from(form.querySelectorAll('select'),s=>s.value)]);form.remove();
      if(nested) {
        drop(container,'as the first and only child of '+index+' - If',()=>{
          const moving=window.dragged;
          moving.record.parent_ui_id=id;
          moving.container.dataset.positionDepth='componentInstance_'+index+'_3';
          events.push('nested move');
        });
        return;
      }
      if(record.condition.includes('ISNOTEMPTY')) drop(container,'as first action inside '+(index+1)+' - If',()=>{});
      if(kind==='Else If') {
        drop(container,'as the first and only child of '+(index+1)+' - Else If',()=>{
          const moving=window.dragged;
          savedSteps.splice(savedSteps.indexOf(moving.record),1);
          savedSteps.push(moving.record);moving.record.parent_ui_id=id;
          tail.before(moving.container);
          Array.from(canvas.querySelectorAll('.actionContainer')).forEach((row,i)=>{
            const link=row.querySelector('a[id$="_expand_form"]');
            link.id='flow_action_'+i+'_expand_form';
            if(link.hasAttribute('aria-label')) link.setAttribute('aria-label',link.getAttribute('aria-label').replace(/Action \d+/,'Action '+(i+1)));
            row.dataset.positionDepth='componentInstance_'+i+'_'+(row===moving.container?2:1);
          });
          drop(moving.container,'after '+savedSteps.length+' - Log',()=>{});
          events.push('move');
        });
        return;
      }
      const row=add(container,'');row.className='instance-type-new active';menu(row,true);
    };
  };
  function menu(row,child) {
    row.innerHTML='<button id="flow_action_newAction">Action</button><button id="flow_action_newFlowLogic">Logic</button>';
    row.lastChild.onclick=()=>{
      const list=add(document.body,'<button aria-label="If">If</button>');list.className='flowlogic-picker-list';
      list.firstChild.onclick=()=>{
        list.remove();row.replaceChildren();action(true,child);
        if(batch) {
          row.innerHTML='<button id="flow_action_btnToggleAction">Add</button>';
          row.firstChild.onclick=()=>menu(row,false);
        }
      };
      if(batch) for(const name of ['Else If','End Flow']) {
        const option=add(list,'<button>'+name+'</button>').firstChild;
        option.setAttribute('aria-label',name);
        option.onclick=()=>{
          list.remove();row.replaceChildren();action(true,child,name);
          if(row===tail) menu(tail,false);
        };
      }
    };
    row.firstChild.onclick=()=>{
      const results=add(document.body,'<input id="action-picker-search-input"><div id="action-picker-search-results"></div>');
      results.firstChild.oninput=()=>{
        if(batch && [custom,lookup,notify].includes(results.firstChild.value)) {
          const kind=results.firstChild.value;
          const picker=results.lastChild;
          picker.innerHTML='<ul class="picker-scope-list"><li>Most Recent</li><li class="action-picker-result-header">Installed Spokes</li>'+
            '<li><button aria-label="QA Spoke">QA Spoke</button></li><li class="action-picker-result-header">Not Installed Spokes</li>'+
            '<li><button aria-label="QA Spoke">QA Spoke</button></li></ul><div class="picker-result-list"></div>';
          const button=picker.querySelector('button');
          if(kind!==custom) button.setAttribute('aria-label','Global');
          let delayedResult=kind===lookup;
          button.onclick=()=>{
            button.parentElement.className='selected';
            const list=picker.lastChild;
            list.innerHTML='<button class="button-left" aria-label="Category Default: '+kind+'">'+kind+'</button>';
            list.firstChild.onclick=()=>{results.remove();row.replaceChildren();action(false,child,kind);menu(tail,false);};
            if(delayedResult) {
              delayedResult=false;
              setTimeout(()=>{button.parentElement.className='';list.replaceChildren();},100);
            }
            if(ambiguous) list.append(list.firstChild.cloneNode(true));
          };
          return;
        }
        if(results.firstChild.value!=='Log') return;
        const button=add(results.lastChild,'<button aria-label="Log" class="rm-btn-action">Log</button>').firstChild;
        button.onclick=()=>{
          results.remove();row.replaceChildren();action(false,child);
          if(batch && row===tail) {
            tail.innerHTML='<button id="flow_action_btnToggleAction">Add</button>';
            tail.firstChild.onclick=()=>menu(tail,false);
          }
        };
        if(ambiguous) button.after(button.cloneNode(true));
      };
    };
  }
  tail.firstChild.onclick=()=>menu(tail,false);
}

async function main() {
  for(const plan of [log,condition,build,create]) assert.deepEqual(globalThis.flokyFlowPlan({...plan,command:'x'}),plan);
  for(const bad of [{...log,priority:2},{...log,message:'{{number}}'},{...log,message:'abc\u202e'},
    {...condition,priority:0},{...create,application:''},{...log,operation:'activate'}]) assert.equal(globalThis.flokyFlowPlan(bad),null);
  const browser=await chromium.launch({channel:'chromium',executablePath:process.env.FK_BROWSER,headless:true});
  try {
    const page=await browser.newPage();
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'}));
    async function load(url) {await page.goto(url);await page.addScriptTag({path:file});}
    const run=plan=>page.evaluate(([p,url])=>globalThis.flokyStudioBuild(p,url,'Source'),[plan,editor(first)]);
    await load(editor(first));
    async function check(plan,params,result,expected) {
      await page.evaluate(mount,params);
      const status=await run(plan);
      assert.equal(status,result,JSON.stringify([plan.operation,params,status,errors,await page.locator('body').innerText()]));
      assert.deepEqual(await page.evaluate(()=>events),expected);
      assert.equal(await page.evaluate(()=>!!window.flokyBuilding),false);
      console.log('PASS',plan.operation,params,status);
    }
    await check({operation:'refresh_saved'},{modified:true},'unavailable',[]);
    await check({operation:'refresh_saved'},{active:true},'unavailable',[]);
    await check({operation:'refresh_saved'},{name:'Different'},'stale',[]);
    await load(shell(first));
    await page.evaluate(url=>{
      const f=document.createElement('iframe');f.src=url;document.body.append(f);
    },editor(first));
    const child=page.frames().find(f=>f.parentFrame());
    await child.waitForURL(editor(first));
    await child.addScriptTag({path:file});
    await child.evaluate(mount,{});
    const reloaded=page.waitForEvent('framenavigated',{predicate:f=>f===child,timeout:5000});
    await child.evaluate(url=>globalThis.flokyStudioBuild({operation:'refresh_saved'},url,'Source'),editor(first));
    await reloaded;
    assert.equal(page.url(),shell(first));
    assert.equal(child.url(),editor(first));
    assert.equal(await child.locator('#app-floweditor').count(),0);
    console.log('PASS saved Flow reloads only the active editor frame');
    await load(editor(first));
    await check(log,{},'created',[['root',log.message]]);
    await check(condition,{incident:true},'created',[['If','=','1'],['child',log.message]]);
    const complete=['Incident [incident]',['If','=','2'],['child',log.message]];
    await check(build,{},'created',complete);
    await check(build,{modified:true},'unavailable',[]);
    await check(build,{afterWrite:'Inactive Status: Modified',loading:true},'created',complete);
    await check(build,{afterWrite:'Active Status: Published'},'partial',[]);
    await check(build,{afterWrite:'Inactive Autosave error Read-only Status: Modified'},'partial',[]);
    await check(build,{incident:true},'unavailable',[]);
    await check(log,{name:'Changed'},'stale',[]);
    await check(log,{active:true},'unavailable',[]);
    await check(log,{ambiguous:true},'unavailable',[]);
    await check(condition,{incident:true,wrongPill:true},'partial',[]);
    await check(log,{lose:true},'partial',[['root','']]);
    await check({operation:'core',kind:'action',expected:[],trigger:'Incident Created',
      action:{name:'Look Up Record',spoke:'Global',values:[
        {field:'table',type:'table_name',value:'incident'},
        {field:'conditions',type:'conditions',clauses:[{field:'active',label:'Active',operator:'equals',value:true}]},
        {field:'sort_column',type:'field_name',value:'sys_created_on'}
      ]}},{batch:'native',incident:true},'created',[{table:'incident',conditions:'active=true',sort_column:'sys_created_on'}]);
    await page.evaluate(mount,{});
    const stopping=run(log);
    await page.locator('.rm-btn-action').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await stopping,'unavailable');
    assert.deepEqual(await page.evaluate(()=>events),[]);
    console.log('PASS trusted interruption before insertion');
    for(const app of ['Different',create.application,'Blank']) {
      await load(shell(first));
      await page.exposeFunction('mount'+app.split(' ')[0],async name=>{
        const child=page.frames().find(f=>f.url()===editor(second));
        await child.evaluate(mount,{name});
      });
      await page.evaluate(({src,dest,route,app})=>{
        const root=document.body.attachShadow({mode:'open'});
        root.innerHTML='<button class="asset-creation-btn" aria-label="Create">Create</button><iframe id="testFrame"></iframe>';
        const frame=root.lastChild;frame.src=src;
        root.firstChild.onclick=()=>{
          const flow=document.createElement('button');flow.className='menu-item-container';flow.role='menuitem';flow.textContent='Flow';
          root.append(flow);flow.onclick=()=>{
            frame.onload=()=>{
              const form=frame.contentDocument.body.attachShadow({mode:'open'});
              form.innerHTML='<label>Flow name<input class="now-input-native"></label>'+
                '<label>Application<input class="now-typeahead-native-input"></label><button disabled class="now-button -primary">Build flow</button>';
              form.querySelector('.now-typeahead-native-input').value=app;
              const input=form.querySelector('input'),button=form.querySelector('button');
              input.oninput=()=>button.disabled=false;
              button.onclick=()=>{
                window.created=(window.created || 0)+1;
                history.replaceState({},'',route);
                frame.onload=()=>window['mount'+app.split(' ')[0]](input.value);
                frame.src=dest;
              };
            };
            frame.src='/new';
          };
        };
      },{src:editor(first),dest:editor(second),route:shell(second),app});
      const frame=await page.waitForFunction(()=>document.body.shadowRoot.querySelector('iframe').contentDocument?.location.href.includes('flow-designer'));
      await frame.dispose();
      await page.frames().find(f=>f.url()===editor(first)).evaluate(mount,{});
      const plan=app==='Blank'?globalThis.flokyFlowPlan({operation:'create_draft',application:app,flow_name:'Empty'}):create;
      const status=await run(plan);
      assert.equal(status,app===plan.application?'created':'unavailable',JSON.stringify([status,app,errors]));
      assert.equal(await page.evaluate(()=>window.created || 0),app===plan.application?1:0);
      if(status==='created') assert.deepEqual(await page.frames().find(f=>f.url()===editor(second)).evaluate(()=>events),app==='Blank'?[]:complete);
      console.log('PASS',plan.operation,app,status);
    }
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
}
module.exports={mount};
if(require.main===module) main().catch(e=>{console.error(e);process.exitCode=1;});
