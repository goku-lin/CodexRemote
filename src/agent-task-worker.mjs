import path from 'node:path';
import { AgentRun, readRunJson, writeRunJson, displayText, webAgentModes } from './agent-runs.mjs';
import { loadModelRouterConfig, delegateToAgent, listConfiguredModels } from './model-router.mjs';

const directory = path.resolve(process.argv[2]);
async function runHeadlessTask(entry,config,job){
  const run=new AgentRun({directory:path.dirname(directory),id:job.requestId,request:{alias:entry.alias,model:entry.id,execution:entry.execution,
    task:job.task,cwd:job.cwd,mode:job.mode,projectId:job.projectId,sourceThreadId:job.sourceThreadId}});
  const controller=new AbortController(),seenTools=new Set();
  let preview='';
  const checkCancellation=()=>{
    try{run.heartbeat();const cancel=run.cancelRequest();if(cancel)controller.abort(new Error(cancel.reason));}
    catch(error){controller.abort(error);}
  };
  checkCancellation();
  const timer=setInterval(checkCancellation,1000);timer.unref();
  try{
    const result=await delegateToAgent({...job,config,signal:controller.signal,progress:update=>{
      if(update.pid){run.launched(update.pid);run.event({kind:'connected'});return;}
      if(update.delta)preview=(preview+update.delta).slice(-16_000);
      if(update.tool && !seenTools.has(update.stepId)){
        seenTools.add(update.stepId);run.state.toolCallCount++;
        run.event({kind:'tool_start',name:displayText(update.tool,100),id:String(update.stepId)});
      }
      run.patch({state:update.state,preview:displayText(preview),lastModelAt:Date.now()});
    }});
    run.patch({model:result.rawModel || entry.id,sessionId:result.sessionId || null,usage:result.usage || null,preview:''});
    run.event({kind:'result',text:displayText(result.text,16000)});
    run.finish('completed');
  }catch(error){
    run.finish(controller.signal.aborted ? 'cancelled' : error.code==='timed_out' ? 'timed_out' : 'failed',error.message);
  }finally{clearInterval(timer);}
}

try {
  const job = readRunJson(path.join(directory, 'job.json'));
  if (!job) throw new Error('子代理任务不存在。');
  const config = await loadModelRouterConfig(job.configFile);
  // The shared store is selected by the caller, even in isolated test configs.
  const expected=readRunJson(path.join(directory,'status.json'))?.execution;
  const entry = listConfiguredModels(config).find(model => model.alias === job.model && model.execution===expected && webAgentModes.get(model.execution)?.includes(job.mode));
  if (!entry) throw new Error('这个任务没有有效的执行器配置。');
  config.providers[entry.provider].runsDirectory = path.dirname(directory);
  if(entry.execution==='claude-cli')await delegateToAgent({...job,config,runId:job.requestId,sourceThreadId:job.sourceThreadId ?? null});
  else await runHeadlessTask(entry,config,job);
} catch (error) {
  const file = path.join(directory, 'status.json'), status = readRunJson(file);
  if (status && !['completed', 'failed', 'cancelled', 'timed_out'].includes(status.state)) writeRunJson(file, { ...status, state: 'failed', error: displayText(error.message), finishedAt: Date.now() });
  process.exitCode = 1;
}
