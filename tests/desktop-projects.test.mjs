import test from 'node:test';
import assert from 'node:assert/strict';
import {attachDesktopProjects} from '../src/desktop-projects.mjs';

test('Desktop membership unites moved and multi-root chats without rewriting historical cwd',()=>{
  const state={'local-projects':{game:{id:'game',name:'Game',rootPaths:['E:\\Game','E:\\Art']},art:{id:'art',name:'Art',rootPaths:['E:\\Art']}},'thread-project-assignments':{old:{projectKind:'local',projectId:'game'},art:{projectKind:'local',projectId:'art'},multi:{projectKind:'local',projectId:'game'}}};
  const threads=[{id:'old',cwd:'D:\\Game'},{id:'new',cwd:'E:\\Game'},{id:'art',cwd:'D:\\Art'},{id:'multi',cwd:'E:\\Art'},{id:'ambiguous',cwd:'E:\\Art'},{id:'unrelated',cwd:'F:\\Game'}];
  const result=attachDesktopProjects(threads,state);
  assert.deepEqual(result[0].relayProject,result[1].relayProject);
  assert.equal(result[0].cwd,'D:\\Game');assert.equal(result[0].relayProject.cwd,'E:\\Game');
  assert.equal(result[2].relayProject.id,'art');assert.equal(result[3].relayProject.id,'game');
  assert.equal(result[4].relayProject,undefined);assert.equal(result[5].relayProject,undefined);
  assert.equal(threads[0].relayProject,undefined);
  state['local-projects'].game.rootPaths=['F:\\Game'];
  assert.equal(attachDesktopProjects(threads,state)[0].relayProject.id,'game');
  assert.equal(attachDesktopProjects(threads,state)[0].relayProject.cwd,'F:\\Game');
});

test('projectless, remote-host and deleted assignments are never guessed from directory names',()=>{
  const state={'local-projects':{game:{id:'game',name:'Game',rootPaths:['E:\\Game']}},'thread-project-assignments':{deleted:{projectKind:'local',projectId:'missing'}},'thread-project-membership-host-ids':{remote:'another-host'},'projectless-thread-ids':['none']};
  const threads=['none','remote','deleted'].map(id=>({id,cwd:'E:\\Game'}));
  assert.deepEqual(attachDesktopProjects(threads,state),threads);
});

test('duplicate multi-root Desktop projects share an identity while namesakes in other directories stay separate',()=>{
  const game={id:'game',name:'Game',rootPaths:['E:\\Game','E:\\Art']};
  const gameCopy={...game,id:'game-copy'};
  const separate={id:'separate',name:'Game',rootPaths:['F:\\Game']};
  const state={'local-projects':{game,gameCopy,separate},'thread-project-assignments':{
    current:{projectKind:'local',projectId:gameCopy.id},old:{projectKind:'local',projectId:game.id}
  }};
  const threads=[{id:'current',cwd:'E:/Game'},{id:'old',cwd:'D:/Game'},{id:'new',cwd:'E:/Art'},{id:'other',cwd:'F:/Game'}];
  const result=attachDesktopProjects(threads,state);
  assert.deepEqual(result[0].relayProject,{id:'game',name:'Game',cwd:'E:\\Game',aliases:['game-copy']});
  assert.deepEqual(result[1].relayProject,result[0].relayProject);
  assert.deepEqual(result[2].relayProject,result[0].relayProject);
  assert.equal(result[3].relayProject.id,'separate');
  assert.equal(result[1].cwd,'D:/Game');
});
