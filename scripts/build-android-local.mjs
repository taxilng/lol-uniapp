#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { parseManifestJson } = require('@dcloudio/uni-cli-shared')

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const localDir = path.join(projectRoot, 'android-local')
const sdkDir = path.join(localDir, 'sdk')
const workDir = path.join(localDir, 'build')
const outputDir = path.join(localDir, 'output')
const frontendBuildDir = path.join(localDir, 'frontend-build')
const expectedSdkArchive = 'Android-SDK@5.34.82692_20261030.zip'
const expectedCompilerVersion = '5.34'
const expectedBuildToolsVersion = '36.0.0'
const expectedCompileSdk = 36
const sourceIconDir = path.join(projectRoot, 'src', 'static', 'app-icons')
const debugKeystore = path.join(localDir, 'debug.keystore')
const packageName = process.env.ANDROID_PACKAGE_NAME || 'com.lolop.query'
const appKey = process.env.DCLOUD_APP_KEY || ''
const androidSdk =
  process.env.ANDROID_SDK_ROOT ||
  process.env.ANDROID_HOME ||
  path.join(os.homedir(), 'Library', 'Android', 'sdk')
const args = new Set(process.argv.slice(2))
const checkOnly = args.has('--check')
const frontendOnly = args.has('--frontend-only')
const skipBuild = args.has('--skip-build')

function log(message) {
  console.log(`[android-local] ${message}`)
}

function fail(message) {
  console.error(`\n[android-local] ERROR: ${message}\n`)
  process.exit(1)
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: options.cwd || projectRoot,
    env: { ...process.env, ...options.env },
    stdio: options.capture ? 'pipe' : 'inherit',
    encoding: 'utf8',
  })

  if (result.error) {
    fail(`${command} 执行失败：${result.error.message}`)
  }
  if (result.status !== 0) {
    const detail = options.capture ? `\n${result.stderr || result.stdout}` : ''
    fail(`${command} 退出码 ${result.status}${detail}`)
  }
  return result.stdout || ''
}

function findSdkArchive() {
  const candidates = [
    path.join(localDir, expectedSdkArchive),
    path.join(os.homedir(), 'Downloads', expectedSdkArchive),
    path.join(projectRoot, expectedSdkArchive),
  ]
  return candidates.find((candidate) => fs.existsSync(candidate))
}

function findJavaHome() {
  const executable = process.platform === 'win32' ? 'java.exe' : 'java'
  const candidates = [
    process.env.JAVA_HOME,
    '/Applications/HBuilderX.app/Contents/HBuilderX/plugins/amazon-corretto',
    path.join(
      os.homedir(),
      'Applications',
      'HBuilderX.app',
      'Contents',
      'HBuilderX',
      'plugins',
      'amazon-corretto',
    ),
    path.join(os.homedir(), '.sdkman', 'candidates', 'java', 'current'),
    '/Library/Java/JavaVirtualMachines',
  ].filter(Boolean)

  for (const candidate of candidates) {
    const javaExecutable = path.join(candidate, 'bin', executable)
    if (fs.existsSync(javaExecutable)) return candidate
  }

  const command = spawnSync('java', ['-XshowSettings:properties', '-version'], {
    encoding: 'utf8',
  })
  const output = `${command.stdout || ''}\n${command.stderr || ''}`
  const home = output.match(/^\s*java\.home\s*=\s*(.+)$/m)?.[1]?.trim()
  return home && fs.existsSync(path.join(home, 'bin', executable)) ? home : null
}

function findHBuilderX() {
  const candidates = [
    process.env.HBUILDERX_APP_PATH,
    process.env.HBUILDERX_HOME,
    '/Applications/HBuilderX.app',
    path.join(os.homedir(), 'Applications', 'HBuilderX.app'),
  ].filter(Boolean)

  for (const appPath of [...new Set(candidates)]) {
    const hbuilderRoot = path.join(appPath, 'Contents', 'HBuilderX')
    const pluginsDir = path.join(hbuilderRoot, 'plugins')
    const nodeExecutable = path.join(pluginsDir, 'node', 'node')
    const compilerDir = path.join(pluginsDir, 'uniapp-cli-vite')
    const compilerEntry = path.join(
      compilerDir,
      'node_modules',
      '@dcloudio',
      'vite-plugin-uni',
      'bin',
      'uni.js',
    )
    const compilerPackageFile = path.join(compilerDir, 'package.json')
    const utsPluginDir = path.join(pluginsDir, 'uniapp-uts-v1')
    const plistFile = path.join(appPath, 'Contents', 'Info.plist')

    if (
      !fs.existsSync(nodeExecutable) ||
      !fs.existsSync(compilerEntry) ||
      !fs.existsSync(compilerPackageFile) ||
      !fs.existsSync(utsPluginDir)
    ) {
      continue
    }

    const compilerPackage = JSON.parse(
      fs.readFileSync(compilerPackageFile, 'utf8'),
    )
    const compilerVersion =
      String(compilerPackage.version || '').match(/^(\d+\.\d+)/)?.[1] || ''
    const plist = fs.existsSync(plistFile)
      ? fs.readFileSync(plistFile, 'utf8')
      : ''
    const productVersion =
      plist.match(
        /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/,
      )?.[1] ||
      String(compilerPackage.version || '')
    const bundledSassPluginDir = path.join(pluginsDir, 'compile-dart-sass')

    return {
      appPath,
      hbuilderRoot,
      pluginsDir,
      nodeExecutable,
      compilerEntry,
      compilerVersion,
      productVersion,
      utsPluginDir,
      sassPluginDir: fs.existsSync(bundledSassPluginDir)
        ? bundledSassPluginDir
        : projectRoot,
    }
  }

  return null
}

function javaVersion(javaHome) {
  const executable = process.platform === 'win32' ? 'java.exe' : 'java'
  const result = spawnSync(path.join(javaHome, 'bin', executable), ['-version'], {
    encoding: 'utf8',
  })
  const output = `${result.stdout || ''}\n${result.stderr || ''}`
  const match = output.match(/version "(?:1\.)?(\d+)/)
  return match ? Number(match[1]) : null
}

function hasCompileSdkPlatform(version) {
  const platformsDir = path.join(androidSdk, 'platforms')
  if (!fs.existsSync(platformsDir)) return false

  return fs.readdirSync(platformsDir, { withFileTypes: true }).some((entry) => {
    if (!entry.isDirectory()) return false
    const propertiesFile = path.join(
      platformsDir,
      entry.name,
      'source.properties',
    )
    if (!fs.existsSync(propertiesFile)) return false
    const source = fs.readFileSync(propertiesFile, 'utf8')
    return new RegExp(`AndroidVersion\\.ApiLevel\\s*=\\s*${version}(?:\\D|$)`).test(
      source,
    )
  })
}

function hasBuildTools(version) {
  const buildToolsDir = path.join(androidSdk, 'build-tools', version)
  return ['aapt2', 'apksigner'].every((tool) =>
    fs.existsSync(path.join(buildToolsDir, tool)),
  )
}

function findDirectory(parent, name) {
  if (!fs.existsSync(parent)) return null
  const direct = path.join(parent, name)
  if (fs.existsSync(direct)) return direct

  for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const result = findDirectory(path.join(parent, entry.name), name)
    if (result) return result
  }
  return null
}

function extractSdkIfNeeded() {
  const existing = findDirectory(sdkDir, 'HBuilder-Integrate-AS')
  if (existing) return existing

  const archive = findSdkArchive()
  if (!archive) {
    fail(
      `缺少官方离线 SDK。请从 https://nativesupport.dcloud.net.cn/AppDocs/download/android 下载\n` +
        `  ${expectedSdkArchive}\n` +
        `然后放到：${path.join(localDir, expectedSdkArchive)}`,
    )
  }

  const stat = fs.statSync(archive)
  log(`解压 ${archive}（${(stat.size / 1024 / 1024).toFixed(1)} MB）`)
  fs.mkdirSync(sdkDir, { recursive: true })
  run('unzip', ['-q', archive, '-d', sdkDir])

  const extracted = findDirectory(sdkDir, 'HBuilder-Integrate-AS')
  if (!extracted) {
    fail('SDK 已解压，但没有找到 HBuilder-Integrate-AS。请确认下载的是 Android 离线 SDK。')
  }
  return extracted
}

function appInfo() {
  const manifest = parseManifestJson(path.join(projectRoot, 'src'))
  const appid = manifest.appid
  if (!appid) fail('src/manifest.json 中缺少 appid。')

  return {
    appid,
    appName: manifest.name || 'uni-app',
    versionName: manifest.versionName || '1.0.0',
    versionCode: String(manifest.versionCode || 1),
  }
}

function debugKeystoreSha1(javaHome) {
  if (!fs.existsSync(debugKeystore)) return null

  const keytool = javaHome
    ? path.join(
        javaHome,
        'bin',
        process.platform === 'win32' ? 'keytool.exe' : 'keytool',
      )
    : 'keytool'
  const result = spawnSync(
    keytool,
    [
      '-list',
      '-v',
      '-keystore',
      debugKeystore,
      '-storepass',
      'android',
      '-alias',
      'androiddebugkey',
    ],
    { encoding: 'utf8' },
  )
  const output = `${result.stdout || ''}\n${result.stderr || ''}`
  return output.match(/SHA1:\s*([A-F0-9:]+)/i)?.[1] || null
}

function ensureDebugKeystore() {
  if (fs.existsSync(debugKeystore)) return

  fs.mkdirSync(path.dirname(debugKeystore), { recursive: true })
  run('keytool', [
    '-genkeypair',
    '-keystore',
    debugKeystore,
    '-storepass',
    'android',
    '-alias',
    'androiddebugkey',
    '-keypass',
    'android',
    '-dname',
    'CN=Android Debug,O=Android,C=US',
    '-keyalg',
    'RSA',
    '-keysize',
    '2048',
    '-validity',
    '10000',
  ])
}

function findApplicationModule(nativeProjectDir) {
  const preferred = path.join(nativeProjectDir, 'simpleDemo')
  if (fs.existsSync(path.join(preferred, 'build.gradle'))) return preferred

  for (const entry of fs.readdirSync(nativeProjectDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const candidate = path.join(nativeProjectDir, entry.name)
    if (fs.existsSync(path.join(candidate, 'build.gradle'))) return candidate
  }
  fail('官方示例工程中找不到包含 build.gradle 的 Android 应用模块。')
}

function replaceRequired(source, pattern, replacement, label) {
  if (!pattern.test(source)) fail(`无法在原生工程中定位 ${label}。`)
  return source.replace(pattern, replacement)
}

function updateGradle(moduleDir, info) {
  const gradleFile = path.join(moduleDir, 'build.gradle')
  let source = fs.readFileSync(gradleFile, 'utf8')

  source = replaceRequired(
    source,
    /applicationId\s+["'][^"']+["']/,
    `applicationId "${packageName}"`,
    'applicationId',
  )

  if (/namespace\s+["'][^"']+["']/.test(source)) {
    source = source.replace(/namespace\s+["'][^"']+["']/, `namespace "${packageName}"`)
  } else {
    source = source.replace(
      /(android\s*\{)/,
      `$1\n    namespace "${packageName}"`,
    )
  }

  source = source.replace(/compileSdk(?:Version)?\s+\d+/, 'compileSdk 36')
  source = source.replace(
    /buildToolsVersion\s+["'][^"']+["']/,
    'buildToolsVersion "36.0.0"',
  )
  source = source.replace(/minSdk(?:Version)?\s+\d+/, 'minSdk 21')
  source = source.replace(/targetSdk(?:Version)?\s+\d+/, 'targetSdk 36')

  if (/versionCode\s+\d+/.test(source)) {
    source = source.replace(/versionCode\s+\d+/, `versionCode ${info.versionCode}`)
  } else {
    source = source.replace(
      /(defaultConfig\s*\{)/,
      `$1\n        versionCode ${info.versionCode}`,
    )
  }

  if (/versionName\s+["'][^"']+["']/.test(source)) {
    source = source.replace(
      /versionName\s+["'][^"']+["']/,
      `versionName "${info.versionName}"`,
    )
  } else {
    source = source.replace(
      /(defaultConfig\s*\{)/,
      `$1\n        versionName "${info.versionName}"`,
    )
  }

  fs.writeFileSync(gradleFile, source)
}

function updateManifest(moduleDir, info, appKeyValue) {
  const manifestFile = path.join(moduleDir, 'src', 'main', 'AndroidManifest.xml')
  if (!fs.existsSync(manifestFile)) fail(`找不到 AndroidManifest.xml：${manifestFile}`)

  let source = fs.readFileSync(manifestFile, 'utf8')
  if (/<manifest[^>]*\spackage=/.test(source)) {
    source = source.replace(
      /(<manifest[^>]*\spackage=)["'][^"']+["']/,
      `$1"${packageName}"`,
    )
  }
  source = source.replace(
    /android:versionCode="[^"]*"/,
    `android:versionCode="${info.versionCode}"`,
  )
  source = source.replace(
    /android:versionName="[^"]*"/,
    `android:versionName="${info.versionName}"`,
  )
  source = source.replace(
    /(<meta-data\s+[^>]*android:name="dcloud_appkey"[^>]*android:value=)["'][^"']*["']/s,
    `$1"${appKeyValue}"`,
  )
  source = source.replace(
    /android:icon="@(?:mipmap|drawable)\/[^"]+"/,
    'android:icon="@mipmap/icon"',
  )
  fs.writeFileSync(manifestFile, source)

  if (!/android:name="dcloud_appkey"/.test(source)) {
    fail('AndroidManifest.xml 中没有 dcloud_appkey 配置，无法继续。')
  }
}

function updateAppName(moduleDir, appName) {
  const valuesFile = path.join(moduleDir, 'src', 'main', 'res', 'values', 'strings.xml')
  if (!fs.existsSync(valuesFile)) return

  let source = fs.readFileSync(valuesFile, 'utf8')
  if (/<string\s+name="app_name">/.test(source)) {
    source = source.replace(
      /(<string\s+name="app_name">)[^<]*(<\/string>)/,
      `$1${appName}$2`,
    )
  } else {
    source = source.replace(
      /<\/resources>/,
      `    <string name="app_name">${appName}</string>\n</resources>`,
    )
  }
  fs.writeFileSync(valuesFile, source)
}

function buildFrontendWithHBuilderX() {
  const hbuilderx = findHBuilderX()
  if (!hbuilderx) {
    fail(
      '找不到可用的 HBuilderX。默认应从 /Applications/HBuilderX.app 运行，也可通过 HBUILDERX_APP_PATH 指定。',
    )
  }
  if (hbuilderx.compilerVersion !== expectedCompilerVersion) {
    fail(
      `HBuilderX 编译器版本为 ${hbuilderx.compilerVersion || '未知'}，` +
        `离线 SDK 需要 ${expectedCompilerVersion}。请统一 HBuilderX 与离线 SDK 版本。`,
    )
  }

  log(
    `使用 HBuilderX ${hbuilderx.productVersion} 编译 uni-app 资源（Compiler ${hbuilderx.compilerVersion}）`,
  )
  fs.rmSync(frontendBuildDir, { recursive: true, force: true })
  fs.mkdirSync(frontendBuildDir, { recursive: true })

  run(
    hbuilderx.nodeExecutable,
    [
      hbuilderx.compilerEntry,
      'build',
      '-p',
      'app',
      '--mode',
      'app-netlify',
      '--minify',
      'esbuild',
    ],
    {
      cwd: projectRoot,
      env: {
        UNI_PROJECT_TYPE: 'hbuilder',
        UNI_HBUILDERX_PLUGINS: hbuilderx.pluginsDir,
        HX_PLUGIN_PATHS: JSON.stringify({
          'uniapp-cli-vite': path.join(hbuilderx.pluginsDir, 'uniapp-cli-vite'),
          'uniapp-uts-v1': hbuilderx.utsPluginDir,
          'compile-dart-sass': hbuilderx.sassPluginDir,
        }),
        HX_APP_ROOT: hbuilderx.hbuilderRoot,
        RUN_BY_HBUILDERX: '1',
        HX_Version: hbuilderx.productVersion,
        UNI_INPUT_DIR: path.join(projectRoot, 'src'),
        UNI_OUTPUT_DIR: frontendBuildDir,
      },
    },
  )

  const appConfigFile = path.join(frontendBuildDir, 'app-config-service.js')
  if (!fs.existsSync(appConfigFile)) {
    fail(`HBuilderX 编译结束，但没有生成资源入口：${appConfigFile}`)
  }
  const appConfig = fs.readFileSync(appConfigFile, 'utf8')
  const builtCompilerVersion = appConfig.match(
    /["']?compilerVersion["']?\s*:\s*["']([^"']+)["']/,
  )?.[1]
  if (
    builtCompilerVersion !== expectedCompilerVersion &&
    !builtCompilerVersion?.startsWith(`${expectedCompilerVersion}.`)
  ) {
    fail(
      `编译产物版本校验失败。期望 ${expectedCompilerVersion}，` +
        `实际为 ${builtCompilerVersion || '未知'}。`,
    )
  }

  log(`前端资源版本校验通过：${builtCompilerVersion}`)
}

function prepareWebAssets(moduleDir, info) {
  if (!fs.existsSync(frontendBuildDir)) {
    fail('缺少 HBuilderX 前端编译产物。请去掉 --skip-build 重新执行。')
  }

  const appsDir = path.join(moduleDir, 'src', 'main', 'assets', 'apps')
  const targetRoot = path.join(appsDir, info.appid, 'www')
  fs.rmSync(appsDir, { recursive: true, force: true })
  fs.mkdirSync(targetRoot, { recursive: true })
  fs.cpSync(frontendBuildDir, targetRoot, { recursive: true })

  const dcloudControlFile = path.join(
    moduleDir,
    'src',
    'main',
    'assets',
    'data',
    'dcloud_control.xml',
  )
  fs.mkdirSync(path.dirname(dcloudControlFile), { recursive: true })
  fs.writeFileSync(
    dcloudControlFile,
    [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<dcloud_control>',
      '    <apps>',
      `        <app appid="${info.appid}" appver="${info.versionName}" version="${info.versionName}"/>`,
      '    </apps>',
      '</dcloud_control>',
      '',
    ].join('\n'),
  )
}

function copyIcons(moduleDir) {
  const icons = {
    hdpi: 'android-hdpi.png',
    xhdpi: 'android-xhdpi.png',
    xxhdpi: 'android-xxhdpi.png',
    xxxhdpi: 'android-xxxhdpi.png',
  }

  for (const [density, filename] of Object.entries(icons)) {
    const source = path.join(sourceIconDir, filename)
    if (!fs.existsSync(source)) fail(`缺少 Android 图标：${source}`)

    for (const resType of ['mipmap', 'drawable']) {
      const targetDir = path.join(moduleDir, 'src', 'main', 'res', `${resType}-${density}`)
      fs.mkdirSync(targetDir, { recursive: true })
      fs.copyFileSync(source, path.join(targetDir, 'icon.png'))
    }
  }
}

function writeLocalProperties(nativeProjectDir) {
  const sdkPath = androidSdk.replace(/\\/g, '\\\\').replace(/:/g, '\\:')
  fs.writeFileSync(
    path.join(nativeProjectDir, 'local.properties'),
    `sdk.dir=${sdkPath}\n`,
  )
}

function prepareGradleProperties(nativeProjectDir) {
  const file = path.join(nativeProjectDir, 'gradle.properties')
  let source = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  const required = [
    'android.useAndroidX=true',
    'android.enableJetifier=true',
    'org.gradle.jvmargs=-Xmx4096m -Dfile.encoding=UTF-8',
  ]

  for (const line of required) {
    const key = line.split('=')[0]
    if (!new RegExp(`^${key}=`, 'm').test(source)) source += `${line}\n`
  }
  fs.writeFileSync(file, source)
}

function writeSigningScript(nativeProjectDir) {
  const signingFile = path.join(nativeProjectDir, 'local-signing.gradle')
  fs.writeFileSync(
    signingFile,
    `allprojects {
    afterEvaluate { project ->
        def androidExtension = project.extensions.findByName("android")
        if (androidExtension == null) return

        androidExtension.signingConfigs {
            debug {
                storeFile project.rootProject.file("debug.keystore")
                storePassword "android"
                keyAlias "androiddebugkey"
                keyPassword "android"
            }
        }

        androidExtension.buildTypes {
            debug {
                signingConfig androidExtension.signingConfigs.debug
            }
            release {
                signingConfig androidExtension.signingConfigs.debug
            }
        }
    }
}
`,
  )
  return signingFile
}

function findApk(moduleDir) {
  const root = path.join(moduleDir, 'build', 'outputs', 'apk')
  if (!fs.existsSync(root)) return null

  const found = []
  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const candidate = path.join(dir, entry.name)
      if (entry.isDirectory()) visit(candidate)
      else if (entry.name.endsWith('.apk')) found.push(candidate)
    }
  }
  visit(root)
  return found.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] || null
}

function buildToolsPath() {
  const buildToolsRoot = path.join(androidSdk, 'build-tools')
  if (!fs.existsSync(buildToolsRoot)) {
    fail(`找不到 Android Build Tools：${buildToolsRoot}`)
  }
  const versions = fs
    .readdirSync(buildToolsRoot)
    .filter((version) => fs.existsSync(path.join(buildToolsRoot, version, 'aapt2')))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  if (!versions.length) fail('找不到可用的 aapt2。')
  return path.join(buildToolsRoot, versions[0])
}

function validateApk(apkFile, info) {
  const buildTools = buildToolsPath()
  const badging = run(
    path.join(buildTools, 'aapt2'),
    ['dump', 'badging', apkFile],
    { capture: true },
  )
  if (!badging.includes(`package: name='${packageName}'`)) {
    fail(`APK 包名校验失败，期望 ${packageName}。`)
  }
  if (!badging.includes(`versionName='${info.versionName}'`)) {
    fail(`APK 版本名校验失败，期望 ${info.versionName}。`)
  }

  const apksigner = path.join(buildTools, 'apksigner')
  run(apksigner, ['verify', '--print-certs', apkFile])
}

function printCheck(info) {
  const archive = findSdkArchive()
  const extractedSdk = findDirectory(sdkDir, 'HBuilder-Integrate-AS')
  const hbuilderx = findHBuilderX()
  const javaHome = findJavaHome()
  const detectedJavaVersion = javaHome ? javaVersion(javaHome) : null
  const compileSdkReady = hasCompileSdkPlatform(expectedCompileSdk)
  const buildToolsReady = hasBuildTools(expectedBuildToolsVersion)
  const keystoreSha1 = debugKeystoreSha1(javaHome)

  log(`项目：${info.appName}`)
  log(`AppID：${info.appid}`)
  log(`Android 包名：${packageName}`)
  log(`版本：${info.versionName} (${info.versionCode})`)
  log(
    `HBuilderX：${
      hbuilderx
        ? `${hbuilderx.productVersion} (${hbuilderx.appPath})`
        : '[缺失或安装不完整]'
    }`,
  )
  log(
    `App 编译器：${
      hbuilderx
        ? `${hbuilderx.compilerVersion} ${
            hbuilderx.compilerVersion === expectedCompilerVersion
              ? '[OK]'
              : `[需要 ${expectedCompilerVersion}]`
          }`
        : `[缺失，需要 ${expectedCompilerVersion}]`
    }`,
  )
  log(
    `Java：${javaHome ? `${javaHome} (${detectedJavaVersion || '版本未知'})` : '[缺失 Java 17+]'}`,
  )
  log(`Android SDK：${androidSdk}${fs.existsSync(androidSdk) ? ' [OK]' : ' [缺失]'}`)
  log(
    `Android 平台：API ${expectedCompileSdk}${compileSdkReady ? ' [OK]' : ' [缺失]'}`,
  )
  log(
    `Build Tools：${expectedBuildToolsVersion}${buildToolsReady ? ' [OK]' : ' [缺失]'}`,
  )
  log(`离线 SDK：${extractedSdk || archive || `[缺失] ${expectedSdkArchive}`}`)
  log(`AppKey：${appKey ? '[已设置]' : '[未设置 DCLOUD_APP_KEY]'}`)
  log(
    `调试证书：${fs.existsSync(debugKeystore) ? debugKeystore : '[首次构建自动生成]'}`,
  )
  log(`证书 SHA1：${keystoreSha1 || '[暂时无法读取]'}`)
}

function main() {
  const info = appInfo()

  if (checkOnly) {
    printCheck(info)
    return
  }

  if (frontendOnly) {
    buildFrontendWithHBuilderX()
    return
  }

  if (!appKey) {
    fail(
      '缺少 DCLOUD_APP_KEY。请先在 DCloud 开发者中心为当前 AppID、包名和证书 SHA1 生成离线打包 AppKey，然后运行：\n' +
        `  DCLOUD_APP_KEY=你的Key npm run build:android:local`,
    )
  }
  if (!fs.existsSync(androidSdk)) {
    fail(`找不到 Android SDK：${androidSdk}`)
  }
  if (!hasCompileSdkPlatform(expectedCompileSdk)) {
    fail(`Android SDK 中缺少 API ${expectedCompileSdk} 平台。`)
  }
  if (!hasBuildTools(expectedBuildToolsVersion)) {
    fail(`Android SDK 中缺少 Build Tools ${expectedBuildToolsVersion}。`)
  }
  const javaHome = findJavaHome()
  if (!javaHome || (javaVersion(javaHome) || 0) < 17) {
    fail('离线打包需要 Java 17 或更高版本，但当前没有找到可用 JDK。')
  }

  ensureDebugKeystore()
  const sourceNativeProject = extractSdkIfNeeded()

  if (!skipBuild) {
    buildFrontendWithHBuilderX()
  }

  log('复制官方 Android 原生工程')
  fs.rmSync(workDir, { recursive: true, force: true })
  fs.mkdirSync(workDir, { recursive: true })
  const nativeProjectDir = path.join(workDir, 'HBuilder-Integrate-AS')
  fs.cpSync(sourceNativeProject, nativeProjectDir, {
    recursive: true,
    preserveTimestamps: true,
  })

  const moduleDir = findApplicationModule(nativeProjectDir)
  updateGradle(moduleDir, info)
  updateManifest(moduleDir, info, appKey)
  updateAppName(moduleDir, info.appName)
  prepareWebAssets(moduleDir, info)
  copyIcons(moduleDir)
  fs.copyFileSync(debugKeystore, path.join(nativeProjectDir, 'debug.keystore'))
  writeLocalProperties(nativeProjectDir)
  prepareGradleProperties(nativeProjectDir)
  const signingFile = writeSigningScript(nativeProjectDir)

  const gradlew = path.join(nativeProjectDir, 'gradlew')
  if (!fs.existsSync(gradlew)) {
    fail('官方示例工程中找不到 gradlew，请确认离线 SDK 完整解压。')
  }

  log('执行 Gradle 本地编译（不会上传或调用云端打包）')
  run(gradlew, [
    'assembleRelease',
    `-I=${signingFile}`,
    '--no-daemon',
  ], {
    cwd: nativeProjectDir,
    env: {
      JAVA_HOME: javaHome,
      ANDROID_SDK_ROOT: androidSdk,
      ANDROID_HOME: androidSdk,
    },
  })

  const builtApk = findApk(moduleDir)
  if (!builtApk) fail('Gradle 已结束，但没有找到 release APK。')

  fs.mkdirSync(outputDir, { recursive: true })
  const outputApk = path.join(outputDir, 'lolop-query-release.apk')
  fs.copyFileSync(builtApk, outputApk)
  validateApk(outputApk, info)

  log(`APK 已生成并通过校验：${outputApk}`)
}

main()
