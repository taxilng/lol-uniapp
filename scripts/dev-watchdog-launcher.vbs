' 看门狗启动器：隐藏窗口运行 dev-watchdog.mjs（由计划任务 lol-dev-watchdog 调用）
Set sh = CreateObject("WScript.Shell")
sh.Run """C:\Users\taxilng\.workbuddy\binaries\node\versions\22.23.4-6\node.exe"" ""D:\FrontEnd\lol-uniapp\scripts\dev-watchdog.mjs""", 0, False
