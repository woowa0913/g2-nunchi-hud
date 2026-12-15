declare const __PARENT_DEVICE__:boolean
// Only the parenting simulator server resolves the team menu through this
// adapter. The shared app and its packaged entry point keep their own flow.
import {createAppFlow as teamFlow, type AppFlow, type FlowDeps} from '../src/hud/appFlow'
import {APP_MODES} from '../src/hud/modes'

export function createAppFlow(deps:FlowDeps, nav:Pick<Location,'search'|'replace'>=location):AppFlow {
  const query=new URLSearchParams(nav.search)
  const restore=query.get('returnTo')==='parenting'
  query.delete('returnTo')
  let switching=false, restoring=false
  const flow=teamFlow({...deps,showMenu(view){if(!restoring)deps.showMenu(view)}})
  return {
    get screen(){return flow.screen},
    get mode(){return flow.mode},
    get menuIndex(){return flow.menuIndex},
    menu:flow.menu,
    skipAsk:flow.skipAsk,
    refreshRecap:flow.refreshRecap,
    start(){
      // Menu movement in the shared flow is synchronous. Paint just the final row.
      if(restore){
        restoring=true
        const target=APP_MODES.findIndex(m=>m.key==='parenting')
        for(let i=0;i<target;i++)void flow.handle('down')
        restoring=false
      }
      flow.start()
    },
    async handle(input){
      if(switching)return
      if(input==='tap'&&flow.screen==='menu'&&flow.menu().menuIcons&&APP_MODES[flow.menuIndex]?.key==='parenting'){
        switching=true
        // Leave the menu before it opens a microphone or starts recording.
        if(typeof __PARENT_DEVICE__!=='undefined'&&__PARENT_DEVICE__)query.set('active','1')
        nav.replace('/parenting/'+(query.size?'?'+query:''))
        return
      }
      return flow.handle(input)
    },
  }
}
