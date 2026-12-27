import {tools} from './tools/commands.mjs'

const [command,...args] = process.argv.slice(2)
try {
  if (!command || ['-h','--help','list'].includes(command)) {
    console.log('node kit/kontur.mjs <command> --help\n')
    for (const [k,v] of Object.entries(tools)) console.log(k.padEnd(14)+v)
    console.log('demo          Две пластины с разницей положения отверстия 1 мм')
  } else {
    if (command!=='demo' && !Object.hasOwn(tools,command)) throw Error('Unknown command: '+command)
    const {runTool} = await import('./consumer/kontur.mjs')
    const result = command==='demo'
      ? await (await import('./examples/demo.mjs')).demo(args,runTool)
      : runTool(command,args)
    console.log(result.help || JSON.stringify(result))
    process.exitCode = result.code
  }
} catch (error) {
  console.log(JSON.stringify({code:3,decision:'error',reason:error.message}))
  process.exitCode = 3
}
