<template>
  <!-- 拖拽排序时禁止页面滚动（小程序端 catchtouchmove 拦不住页面原生滚动） -->
  <!-- #ifdef MP -->
  <page-meta :page-style="pageMetaStyle" />
  <!-- #endif -->
  <view
    class="settings-page max-w-screen-xl mx-auto h-full overflow-y-auto"
    :class="{ 'settings-dragging': draggingIndex >= 0 }"
    @touchstart="trackWuwanTouch('start', $event)"
    @touchmove="trackWuwanTouch('move', $event)"
    @touchend="trackWuwanTouch('end', $event)"
  >
    <view class="settings-header">
      <view class="settings-header-copy">
        <view class="settings-title-row">
          <text class="settings-title">设置</text>
          <text class="settings-version">{{ appVersion }}</text>
        </view>
        <text class="settings-subtitle">管理查询偏好、账号和本地数据</text>
      </view>
      <view
        class="home-entry"
        hover-class="home-entry-hover"
        :hover-stay-time="80"
        @click="goHome"
      >
        <view class="home-entry-icon">
          <uv-icon name="home-fill" size="13" color="#ffffff"></uv-icon>
        </view>
        <text class="home-entry-text">回到主页</text>
      </view>
    </view>

    <view class="settings-section">
      <text class="section-label">查询设置</text>
      <view class="settings-list">
        <view class="collapse-trigger" @click="tableVisible = !tableVisible">
          <view class="trigger-copy">
            <text class="trigger-title">批量查询的召唤师</text>
            <text class="trigger-hint">
              {{
                tableVisible
                  ? `${tableUsers.length} 个召唤师`
                  : "显示、删除与排序"
              }}
            </text>
          </view>
          <uv-icon
            :name="tableVisible ? 'arrow-down' : 'arrow-right'"
            size="16"
            color="#94a3b8"
          ></uv-icon>
        </view>
        <view v-if="tableVisible" class="expand-area">
          <view class="table-header table-row">
            <text class="flex-1">昵称</text>
            <text class="w-20 text-center">显示</text>
            <text class="w-20 text-center">删除</text>
          </view>
          <view
            class="table-row table-body-row"
            v-for="(row, index) in tableUsers"
            :key="row.value"
            :class="{ 'table-row-dragging': draggingIndex === index }"
            @mousedown="onRowMouseDown(row, index, $event)"
            @mousemove="onRowMouseMove($event)"
            @mouseup="onRowMouseUp($event)"
          >
            <!-- 只有昵称区接管触摸（长按拖动排序），显示/删除两列不拦手势，
                 这样在开关、删除按钮上以及列表空白处都能正常上下滑动页面 -->
            <view
              class="flex-1 table-name"
              @touchstart="onRowPressStart(row, index, $event)"
              @touchmove="onRowPressMove($event)"
              @touchend="onRowPressEnd($event)"
              @touchcancel="onRowPressEnd($event)"
            >
              <text class="table-name-text" @click.stop="copyRowNickname(row)">
                {{ row.label }}
              </text>
              <text
                class="name-tip"
                :class="{ 'name-tip-done': copiedTip === row.value }"
                @click.stop="copyRowNickname(row)"
              >
                {{ copiedTip === row.value ? "已复制" : "点击复制" }}
              </text>
            </view>
            <!-- 整格可点：小程序里 20px 的开关本体太小，容易点不中 -->
            <view class="w-20 flex justify-center" @click="toggleRowVisible(row)">
              <uv-switch :model-value="row.visible" size="20"></uv-switch>
            </view>
            <view class="w-20 flex justify-center">
              <uv-button
                size="small"
                type="error"
                :plain="true"
                text="删除"
                @click="deleteUser(index)"
              ></uv-button>
            </view>
          </view>
        </view>

        <view class="section-divider"></view>
        <uv-form class="settings-form" labelPosition="top" labelWidth="200">
          <uv-form-item label="默认页面" borderBottom @click="openRolePick3">
            <uv-input
              v-model="defaultPage"
              disabled
              disabledColor="#ffffff"
              placeholder="请选择"
              border="none"
            ></uv-input>
            <template v-slot:right>
              <uv-icon name="arrow-right" color="#94a3b8"></uv-icon>
            </template>
          </uv-form-item>
          <uv-form-item label="接口地址" borderBottom @click="openRolePick4">
            <uv-input
              v-model="baseUrl"
              disabled
              disabledColor="#ffffff"
              placeholder="请选择"
              border="none"
            ></uv-input>
            <template v-slot:right>
              <uv-icon name="arrow-right" color="#94a3b8"></uv-icon>
            </template>
          </uv-form-item>
          <uv-form-item label="vConsole调试" borderBottom>
            <uv-radio-group
              class="vconsole-radio"
              v-model="vconsoleEnabled"
              placement="row"
              @change="onVconsoleChange"
            >
              <uv-radio
                :customStyle="{ marginRight: '16px' }"
                label="关闭"
                :name="false"
              ></uv-radio>
              <uv-radio label="开启" :name="true"></uv-radio>
            </uv-radio-group>
          </uv-form-item>
          <uv-form-item label="接口日志" borderBottom @click="openDebugLogs">
            <uv-input
              v-model="debugLogHint"
              disabled
              disabledColor="#ffffff"
              border="none"
            ></uv-input>
            <template v-slot:right>
              <uv-icon name="arrow-right" color="#94a3b8"></uv-icon>
            </template>
          </uv-form-item>
          <!-- 地址7/地址8 已隐藏（云函数来源校验失效），AppSecret 输入区域暂时不展示 -->
        </uv-form>
      </view>
    </view>

    <view class="settings-section">
      <text class="section-label">数据整理</text>
      <view class="settings-list">
        <view class="collapse-trigger" @click="mergeVisible = !mergeVisible">
          <view class="trigger-copy">
            <text class="trigger-title">数据合并</text>
            <text class="trigger-hint">将账号数据合并到目标表格</text>
          </view>
          <uv-icon
            :name="mergeVisible ? 'arrow-down' : 'arrow-right'"
            size="16"
            color="#94a3b8"
          ></uv-icon>
        </view>
        <view v-if="mergeVisible" class="expand-area">
          <view class="merge-columns">
            <text class="merge-column">源数据</text>
            <text class="merge-column">合并到</text>
            <text class="merge-switch-label">合并</text>
            <text class="merge-action-label"></text>
          </view>
          <view
            class="merge-row"
            v-for="(single, index) in mergeList"
            :key="index"
          >
            <view class="merge-field" @click="openMergePick('source', index)">
              <uv-input
                v-model="single.sourceName"
                disabled
                disabledColor="#ffffff"
                placeholder="请选择"
                border="none"
              ></uv-input>
            </view>
            <view class="merge-field" @click="openMergePick('target', index)">
              <uv-input
                v-model="single.targetName"
                disabled
                disabledColor="#ffffff"
                placeholder="请选择"
                border="none"
              ></uv-input>
            </view>
            <view class="merge-switch">
              <uv-switch v-model="single.enabled" size="20"></uv-switch>
            </view>
            <uv-button
              class="merge-delete"
              size="small"
              :plain="true"
              type="error"
              @click="deleteLine(index)"
            >
              删除
            </uv-button>
          </view>
          <view class="action-row">
            <uv-button size="small" type="success" @click="addLine">
              添加一行
            </uv-button>
            <uv-button
              size="small"
              type="primary"
              text="确认"
              @click="saveLine"
            ></uv-button>
          </view>
        </view>
      </view>
    </view>
    <!-- <view class="mb-4 mt-4">
      <uv-link href="http://www.jddld.com/" text="大乱斗buff查询"></uv-link>
    </view>
    <uv-link
      href="https://lol.qq.com/gicp/news/423/2/1334/1.html"
      text="LOL版本公告"
    ></uv-link> -->
    <view class="settings-section">
      <text class="section-label">账号</text>
      <view class="settings-list account-panel">
        <uv-tabs
          :list="tabAccountList"
          :activeStyle="{ color: '#1d4ed8', fontWeight: '600' }"
          :inactiveStyle="{ color: '#64748b' }"
          :lineWidth="24"
          :lineHeight="3"
          lineColor="#2563eb"
          :itemStyle="{ height: '44px', fontSize: '14px' }"
          @click="changtab"
          :current="activeTab"
        ></uv-tabs>
        <view v-if="activeTab === 0" class="tab-panel">
          <template v-if="syncUsernameLogged">
            <view class="account-summary">
              <view class="account-summary-copy">
                <text class="summary-label">当前同步账号</text>
                <text class="summary-name">{{ syncUsernameLogged }}</text>
              </view>
              <uv-button
                type="error"
                size="small"
                :plain="true"
                :loading="loading"
                @click="logout"
              >
                退出
              </uv-button>
            </view>
            <view class="action-row account-actions">
              <uv-button
                size="small"
                type="primary"
                icon="arrow-downward"
                plain
                text="同步"
                :loading="loading"
                @click="synchronous"
              ></uv-button>
              <uv-button
                size="small"
                type="success"
                icon="arrow-upward"
                plain
                text="备份"
                :loading="loading"
                @click="backups"
              ></uv-button>
            </view>
          </template>
          <template v-else>
            <view class="form-stack">
              <uv-input
                v-model="syncUsername"
                placeholder="请输入账号"
                border="bottom"
                clearable
              ></uv-input>
              <view v-if="captchaBase64" class="captcha-row">
                <uv-input
                  v-model="captcha"
                  placeholder="请输入验证码"
                  border="bottom"
                  clearable
                ></uv-input>
                <img
                  class="captcha-image"
                  :src="captchaBase64"
                  @click="queryCaptcha('refreshCaptcha')"
                />
              </view>
            </view>
            <view class="action-row">
              <uv-button
                v-if="!captchaBase64"
                size="small"
                type="primary"
                text="去注册"
                :loading="loading"
                @click="queryCaptcha('createCaptcha')"
              ></uv-button>
              <uv-button
                v-if="captchaBase64"
                size="small"
                type="primary"
                text="注册"
                :loading="loading"
                @click="syncRegister"
              ></uv-button>
              <uv-button
                size="small"
                type="primary"
                text="登录"
                :loading="loading"
                @click="syncLoginIN"
              ></uv-button>
            </view>
          </template>
        </view>
      </view>
    </view>

    <view class="settings-section">
      <text class="section-label">账号池</text>
      <view class="settings-list">
        <!-- 搜联盟账号池使用情况 -->
        <view class="pool-block">
          <view
            class="collapse-trigger"
            @click="lesoPoolVisible = !lesoPoolVisible"
          >
            <view class="trigger-copy">
              <text
                class="trigger-title pool-title-action"
                @click.stop="onPoolTitleClick"
              >
                搜联盟账号池（地址4）
              </text>
              <text class="trigger-hint">
                {{ lesoAccountRows.length }} 个账号
              </text>
            </view>
            <uv-icon
              :name="lesoPoolVisible ? 'arrow-down' : 'arrow-right'"
              size="16"
              color="#94a3b8"
            ></uv-icon>
          </view>
          <view v-if="lesoPoolVisible" class="expand-area pool-content">
            <view class="account-table">
              <view class="account-table-row account-table-head">
                <text class="flex-1">账号</text>
                <text class="flex-1">状态</text>
                <text class="flex-1">剩余次数</text>
                <text class="w-20 text-center">操作</text>
              </view>
              <view
                v-for="acc in lesoAccountRows"
                :key="acc.name"
                class="account-table-row account-click-row"
                :class="acc.current ? 'account-current' : ''"
                @click="onAccountClick(acc)"
              >
                <text class="flex-1 account-name">{{ acc.name }}</text>
                <text class="flex-1 account-muted">{{ acc.status }}</text>
                <text class="flex-1 account-quota">{{ acc.quotaText }}</text>
                <view class="w-20 flex justify-center" @click.stop>
                  <uv-button
                    size="small"
                    :plain="true"
                    type="error"
                    text="删除"
                    @click="deleteLesoAccount(acc)"
                  ></uv-button>
                </view>
              </view>
              <view v-if="!lesoAccountRows.length" class="empty-state">
                暂无账号，请在下方添加
              </view>
            </view>
            <view class="form-stack pool-form">
              <uv-input
                v-model="lesoAccountInput"
                placeholder="请输入账号"
                border="bottom"
                clearable
              ></uv-input>
              <uv-input
                v-model="lesoPasswordInput"
                type="text"
                placeholder="请输入密码"
                border="bottom"
                clearable
              ></uv-input>
            </view>
            <view class="action-row">
              <uv-button
                size="small"
                type="primary"
                text="保存"
                @click="saveLesoAccount"
              ></uv-button>
            </view>
          </view>
        </view>

        <!-- 峡谷查个分账号池（峡谷查个分） -->
        <view class="pool-block">
          <view
            class="collapse-trigger"
            @click="czjPoolVisible = !czjPoolVisible"
          >
            <view class="trigger-copy">
              <text
                class="trigger-title pool-title-action"
                @click.stop="onCzjPoolTitleClick"
              >
                峡谷查个分账号池（地址5）
              </text>
              <text class="trigger-hint">
                {{ czjAccountRows.length }} 个账号
              </text>
            </view>
            <uv-icon
              :name="czjPoolVisible ? 'arrow-down' : 'arrow-right'"
              size="16"
              color="#94a3b8"
            ></uv-icon>
          </view>
          <view v-if="czjPoolVisible" class="expand-area pool-content">
            <view class="form-stack" style="margin-bottom: 8px">
              <uv-input
                v-model="checkinCode"
                placeholder="签到口令（公众号获取）"
                border="bottom"
                clearable
                @blur="saveCheckinCode"
              ></uv-input>
            </view>
            <view class="account-table">
              <view class="account-table-row account-table-head">
                <text class="flex-1">账号</text>
                <text class="flex-1">状态</text>
                <text class="flex-1">剩余次数</text>
                <text class="w-28 text-center">操作</text>
              </view>
              <view
                v-for="acc in czjAccountRows"
                :key="acc.name"
                class="account-table-row account-click-row"
                :class="acc.current ? 'account-current' : ''"
                @click="onCzjAccountClick(acc)"
              >
                <text class="flex-1 account-name">{{ acc.name }}</text>
                <text class="flex-1 account-muted">{{ acc.status }}</text>
                <text class="flex-1 account-quota">{{ acc.quotaText }}</text>
                <view class="w-28 flex justify-center gap-1" @click.stop>
                  <uv-button
                    size="small"
                    :plain="true"
                    type="warning"
                    text="签到"
                    :loading="acc.checkinLoading"
                    @click="checkinCzjAccount(acc)"
                  ></uv-button>
                  <uv-button
                    size="small"
                    :plain="true"
                    type="error"
                    text="删除"
                    @click="deleteCzjAccount(acc)"
                  ></uv-button>
                </view>
              </view>
              <view v-if="!czjAccountRows.length" class="empty-state">
                暂无账号，请在下方添加
              </view>
            </view>
            <view class="form-stack pool-form">
              <uv-input
                v-model="czjAccountInput"
                placeholder="请输入账号"
                border="bottom"
                clearable
              ></uv-input>
              <uv-input
                v-model="czjPasswordInput"
                type="text"
                placeholder="请输入密码"
                border="bottom"
                clearable
              ></uv-input>
            </view>
            <view class="action-row">
              <uv-button
                size="small"
                type="primary"
                text="保存"
                @click="saveCzjAccount"
              ></uv-button>
            </view>
          </view>
        </view>

        <view class="pool-block">
          <view
            class="collapse-trigger"
            @click="wuwanWebPoolVisible = !wuwanWebPoolVisible"
          >
            <view class="trigger-copy">
              <text class="trigger-title">吾玩战绩网页账号池（地址6）</text>
              <text class="trigger-hint">
                {{ wuwanWebAccountRows.length }} 个账号
              </text>
            </view>
            <uv-icon
              :name="wuwanWebPoolVisible ? 'arrow-down' : 'arrow-right'"
              size="16"
              color="#94a3b8"
            ></uv-icon>
          </view>
          <view v-if="wuwanWebPoolVisible" class="expand-area pool-content">
            <view class="account-table">
              <view class="account-table-row account-table-head">
                <text class="flex-1">账号</text>
                <text class="flex-1">状态</text>
                <text class="w-28 text-center">操作</text>
              </view>
              <view
                v-for="acc in wuwanWebAccountRows"
                :key="acc.name"
                class="account-table-row account-click-row"
                :class="acc.current ? 'account-current' : ''"
                @click="onWuwanWebAccountClick(acc)"
              >
                <text class="flex-1 account-name">{{ acc.name }}</text>
                <text class="flex-1 account-muted">{{ acc.status }}</text>
                <view class="w-28 flex justify-center gap-1" @click.stop>
                  <uv-button
                    size="small"
                    :plain="true"
                    type="warning"
                    text="签到"
                    :loading="acc.checkinLoading"
                    @click="checkinWuwanWebAccount(acc)"
                  ></uv-button>
                  <uv-button
                    size="small"
                    :plain="true"
                    type="error"
                    text="删除"
                    @click="deleteWuwanWebAccount(acc)"
                  ></uv-button>
                </view>
              </view>
              <view v-if="!wuwanWebAccountRows.length" class="empty-state">
                暂无账号，请在下方添加
              </view>
            </view>
            <view class="form-stack pool-form">
              <!-- #ifdef MP-WEIXIN -->
              <uv-input
                v-model="wuwanWebBaseInput"
                placeholder="吾玩接口地址（/wuwan-api 代理）"
                border="bottom"
                clearable
              ></uv-input>
              <!-- #endif -->
              <uv-input
                v-model="wuwanWebAccountInput"
                placeholder="请输入吾玩战绩账号"
                border="bottom"
                clearable
              ></uv-input>
              <uv-input
                v-model="wuwanWebPasswordInput"
                type="text"
                placeholder="请输入密码"
                border="bottom"
                clearable
                @input="recordKeyInput"
              ></uv-input>
            </view>
            <view class="action-row">
              <uv-button
                size="small"
                type="primary"
                text="保存"
                @click="saveWuwanWebAccount"
              ></uv-button>
              <uv-button
                size="small"
                type="success"
                text="测试登录"
                :loading="wuwanWebTesting"
                @click="testWuwanWebLogin"
              ></uv-button>
              <!-- #ifdef MP-WEIXIN -->
              <uv-button
                size="small"
                type="info"
                text="保存地址"
                @click="saveWuwanWebBase"
              ></uv-button>
              <!-- #endif -->
            </view>
          </view>
        </view>

        <!-- 地址9：绩查查账号池（cha.888mb.cn / m.888mb.cn 双线路） -->
        <view class="pool-block">
          <view
            class="collapse-trigger"
            @click="jccPoolVisible = !jccPoolVisible"
          >
            <view class="trigger-copy">
              <text class="trigger-title">绩查查账号池（地址9）</text>
              <text class="trigger-hint">
                {{ jccAccountRows.length }} 个账号
              </text>
            </view>
            <uv-icon
              :name="jccPoolVisible ? 'arrow-down' : 'arrow-right'"
              size="16"
              color="#94a3b8"
            ></uv-icon>
          </view>
          <view v-if="jccPoolVisible" class="expand-area pool-content">
            <view class="form-stack" style="margin-bottom: 8px">
              <uv-input
                v-model="jccCheckinCode"
                placeholder="签到口令（公众号获取）"
                border="bottom"
                clearable
                @blur="saveJccCheckinCode"
              ></uv-input>
            </view>
            <view class="account-table">
              <view class="account-table-row account-table-head">
                <text class="flex-1">账号</text>
                <text class="flex-1">状态</text>
                <text class="w-28 text-center">操作</text>
              </view>
              <view
                v-for="acc in jccAccountRows"
                :key="acc.name"
                class="account-table-row account-click-row"
                :class="acc.current ? 'account-current' : ''"
                @click="onJccAccountClick(acc)"
              >
                <text class="flex-1 account-name">{{ acc.name }}</text>
                <text class="flex-1 account-muted">{{ acc.status }}</text>
                <view class="w-28 flex justify-center gap-1" @click.stop>
                  <uv-button
                    size="small"
                    :plain="true"
                    type="warning"
                    text="签到"
                    :loading="acc.checkinLoading"
                    @click="checkinJccAccount(acc)"
                  ></uv-button>
                  <uv-button
                    size="small"
                    :plain="true"
                    type="error"
                    text="删除"
                    @click="deleteJccAccount(acc)"
                  ></uv-button>
                </view>
              </view>
              <view v-if="!jccAccountRows.length" class="empty-state">
                暂无账号，请在下方添加
              </view>
            </view>
            <view class="form-stack pool-form">
              <uv-input
                v-model="jccAccountInput"
                placeholder="请输入绩查查账号"
                border="bottom"
                clearable
              ></uv-input>
              <uv-input
                v-model="jccPasswordInput"
                type="text"
                placeholder="请输入密码"
                border="bottom"
                clearable
              ></uv-input>
            </view>
            <view class="action-row">
              <uv-button
                size="small"
                type="primary"
                text="保存"
                @click="saveJccAccount"
              ></uv-button>
              <uv-button
                size="small"
                type="success"
                text="测试登录"
                :loading="jccTesting"
                @click="testJccLogin"
              ></uv-button>
            </view>
          </view>
        </view>

        <!-- 地址10：WeGame Cookie 配置 -->
        <view class="pool-block">
          <view
            class="collapse-trigger"
            @click="wegamePoolVisible = !wegamePoolVisible"
          >
            <view class="trigger-copy">
              <text class="trigger-title">WeGame 配置（地址10）</text>
              <text class="trigger-hint">
                {{ wegameCookieInput ? '已配置' : '未配置' }}
              </text>
            </view>
            <uv-icon
              :name="wegamePoolVisible ? 'arrow-down' : 'arrow-right'"
              size="16"
              color="#94a3b8"
            ></uv-icon>
          </view>
          <view v-if="wegamePoolVisible" class="expand-area pool-content">
            <view class="form-stack" style="margin-bottom: 8px">
              <uv-textarea
                v-model="wegameCookieInput"
                :maxlength="-1"
                placeholder="请粘贴 WeGame Cookie（登录 wegame.com.cn 后从浏览器 F12 → Network → 任意请求的 Cookie 头复制）"
                :auto-height="true"
              ></uv-textarea>
            </view>
            <view class="form-stack" style="margin-bottom: 8px">
              <uv-input
                v-model="wegameDefaultAreaInput"
                placeholder="默认大区 ID（1=艾欧尼亚, 2=祖安, 3=黑色玫瑰, 5=峡谷之巅...）"
                type="number"
                border="bottom"
                clearable
                @blur="saveWegameDefaultArea"
              ></uv-input>
            </view>
            <view class="action-row">
              <uv-button
                size="small"
                type="primary"
                text="保存 Cookie"
                @click="saveWegameCookie"
              ></uv-button>
              <uv-button
                size="small"
                type="success"
                text="测试连接"
                :loading="wegameTesting"
                @click="testWegameCookie"
              ></uv-button>
              <uv-button
                size="small"
                type="error"
                :plain="true"
                text="清除"
                @click="clearWegameCookie"
              ></uv-button>
            </view>
            <view v-if="wegameTestResult" class="form-stack" style="margin-top: 8px">
              <text class="trigger-hint" :class="wegameTestResult.valid ? 'text-green' : 'text-red'">
                {{ wegameTestResult.message }}
              </text>
            </view>
            <view class="form-stack" style="margin-top: 8px">
              <text class="trigger-hint" style="font-size: 12px; color: #94a3b8;">
                使用方法：\n1. 在浏览器中打开 wegame.com.cn/helper/lol/ 并登录\n2. 按 F12 打开开发者工具 → Network 标签\n3. 刷新页面，点击任意请求（如 SearchPlayer）\n4. 在 Request Headers 中找到 Cookie 头，复制完整值\n5. 粘贴到上方输入框并保存\n\n注意：必须从 Network 面板的请求头复制 Cookie，不能使用 document.cookie（缺少 httpOnly 的 tgp_ticket 和 tgp_biz_ticket 会导致登录失败）。Cookie 会过期，需定期更新。地址10 能查真实开黑成语和自定义模式。\n              </text>
            </view>
          </view>
        </view>
      </view>
    </view>

    <view class="settings-section">
      <text class="section-label">本地数据</text>
      <view class="settings-list">
        <!-- 缓存管理 -->
        <view class="collapse-trigger" @click="cacheVisible = !cacheVisible">
          <view class="trigger-copy">
            <text class="trigger-title">缓存管理</text>
            <text class="trigger-hint">查看、导入或清理本地数据</text>
          </view>
          <uv-icon
            :name="cacheVisible ? 'arrow-down' : 'arrow-right'"
            size="16"
            color="#94a3b8"
          ></uv-icon>
        </view>
        <view v-if="cacheVisible" class="expand-area">
          <view class="action-row cache-actions">
            <uv-button
              size="small"
              type="error"
              :plain="true"
              text="部分清除缓存"
              @click="clearpart"
            ></uv-button>
            <uv-button
              size="small"
              type="error"
              text="全部清除缓存"
              @click="clearAll"
            ></uv-button>
          </view>
          <view class="cache-editor">
            <uv-textarea
              v-model="storageStr"
              :maxlength="-1"
              placeholder="本地缓存的数据"
            ></uv-textarea>
          </view>
          <view class="action-row">
            <uv-button
              size="small"
              type="primary"
              text="导入"
              @click="importStorage"
            ></uv-button>
            <uv-button
              size="small"
              type="primary"
              text="导出"
              @click="exportStorage"
            ></uv-button>
          </view>
        </view>
      </view>
    </view>

    <view class="settings-section settings-section-last">
      <text class="section-label">日志</text>
      <view class="settings-list">
        <view class="collapse-trigger" @click="logVisible = !logVisible">
          <view class="trigger-copy">
            <text class="trigger-title">更新日志</text>
            <text class="trigger-hint">
              {{ appVersion ? `v${appVersion} 更新内容` : "查看版本更新内容" }}
            </text>
          </view>
          <uv-icon
            :name="logVisible ? 'arrow-down' : 'arrow-right'"
            size="16"
            color="#94a3b8"
          ></uv-icon>
        </view>
        <view v-if="logVisible" class="expand-area changelog-area">
          <view
            class="changelog-item"
            v-for="(log, logIndex) in changelogs"
            :key="logIndex"
          >
            <view class="changelog-head">
              <text class="changelog-version">v{{ log.version }}</text>
              <text class="changelog-date">{{ log.date }}</text>
            </view>
            <view
              class="changelog-line"
              v-for="(line, lineIndex) in log.items"
              :key="lineIndex"
            >
              <text class="changelog-dot">•</text>
              <text class="changelog-text">{{ line }}</text>
            </view>
          </view>
        </view>
      </view>
    </view>
    <uv-picker
      ref="pickerRef"
      :columns="[tabList]"
      keyName="name"
      @confirm="modeconfirm"
    ></uv-picker>
    <uv-picker
      ref="pickerRef4"
      :columns="[addressColumns]"
      keyName="label"
      @confirm="modeconfirm4"
    ></uv-picker>
    <uv-picker
      ref="pickerMergeRef"
      :columns="[allUserOptions]"
      keyName="label"
      @confirm="mergeConfirm"
    ></uv-picker>
  </view>
</template>
<script setup>
import {
  ref,
  onMounted,
  onBeforeUnmount,
  watch,
  nextTick,
  getCurrentInstance,
} from "vue";
import { onShow, onLoad } from "@dcloudio/uni-app";
import {
  defaultUser,
  tabList,
  visibleBaseUrlList,
  DisplayMode,
} from "@/utils/area.js";
import { getGuid, getVisibleBaseUrlIndex } from "@/utils/auth.js";
import { EventBus } from "@/utils/event-bus.js";
import { getBspapp } from "@/axios/api.js";
import {
  lesoSelectPoolAccount,
  getLesoAccountPool,
  getLesoAccountIndex,
  getLesoAccountStatus,
  addLesoAccount,
  removeLesoAccount,
  setLesoCurrentAccount,
} from "@/api/leso";
import {
  czjMe,
  czjLoginAndMe,
  czjCheckin,
  getCzjAccountPool,
  addCzjAccount,
  removeCzjAccount,
  isCzjAccountBanned,
  getCzjCurrentAccount,
  setCzjCurrentAccount,
} from "@/api/czj";
import {
  getWuwanWebAccountPool,
  getWuwanWebCurrentAccount,
  hasWuwanWebAuthToken,
  setWuwanWebCurrentAccount,
  addWuwanWebAccount,
  removeWuwanWebAccount,
  wuwanWebLogin,
  wuwanWebCheckin,
  getWuwanWebBaseUrl,
  setWuwanWebBaseUrl,
} from "@/api/wuwanWeb";
import {
  clearHaitunMiniAppSecret,
  getHaitunMiniAppSecret,
  setHaitunMiniAppSecret,
} from "@/api/haitunAdapter";
import {
  getJccAccountPool,
  getJccCurrentAccount,
  hasJccToken,
  setJccCurrentAccount,
  addJccAccount,
  removeJccAccount,
  clearJccToken,
  jccLogin,
  jccCheckin,
} from "@/api/jcc";
import {
  markInteractionStart,
  recordKeyInput,
  recordTouchPoint,
} from "@/utils/wuwanInteraction";
import {
  applyDebugSetting,
  isDebugEnabled,
  setDebugEnabled,
} from "@/utils/debugConsole";
// 构建时由 vite.config.js 从 src/manifest.json 的 versionName 注入
/* global __APP_VERSION__ */
const appVersion =
  typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "";

// 更新日志（默认收起，点击展开）
const logVisible = ref(false);
const changelogs = [
  {
    version: "2.1.32",
    date: "2026年12月20日",
    items: [
      "峡谷详情里，开黑队友的名字也标成橙色加粗了（跟列表的「N黑」用的是同一套算法），自己的名字还是紫色",
      "首页峡谷查询的昵称输入框，清除按钮往左挪了一点，点击区域也加大了，更好按",
    ],
  },
  {
    version: "2.1.31",
    date: "2026年12月19日",
    items: [
      "修复战绩列表点刷新没反应的问题（地址4/6/9 的老缓存数据）",
      "在线时间拿不到时，改成显示最近一局打完的时间",
      "云顶详情去掉了「我的阵容」卡片和「全部玩家」标题，自己的昵称改成紫色",
      "地址1-3 的云顶详情换成和地址4 一样的样式，先用第一份数据把页面显示出来，再用第二份数据补上头像、羁绊和装备图标，打开更快",
    ],
  },
];

// APP 端拿不到页面 WebView 的 document 事件，把真实触摸转报给验证码风控
function trackWuwanTouch(kind, event) {
  try {
    const list = event?.touches?.length ? event.touches : event?.changedTouches;
    const point = list?.[0];
    if (!point) return;
    const x = point.clientX ?? point.pageX ?? point.x ?? 0;
    const y = point.clientY ?? point.pageY ?? point.y ?? 0;
    recordTouchPoint(x, y, kind);
  } catch (error) {
    /* ignore */
  }
}

onLoad(() => {
  markInteractionStart();
});

// 回到主页：上一页就是首页时直接返回（保留首页的查询状态），
// 其它情况（从历史/详情或直接打开设置页）用 reLaunch 回到首页
function goHome() {
  const pages = getCurrentPages();
  const prev = pages.length > 1 ? pages[pages.length - 2] : null;
  const prevRoute = String(prev?.route || "");
  if (prevRoute.indexOf("pages/index/index") > -1) {
    uni.navigateBack({ delta: 1 });
    return;
  }
  uni.reLaunch({ url: "/pages/index/index" });
}

onMounted(() => {
  init();
  initCheckinCode();
  initJccCheckinCode();
  buildCzjRows(getCzjCurrentAccount(), false);
  buildWuwanWebRows();
  buildJccRows();
  wuwanWebBaseInput.value = getWuwanWebBaseUrl();
  initHaitunMiniAppSecret();
  initWegameConfig();
});

function init() {
  initUserOptions();
  initUserTable();
  initBaseUrl();
  initDefaultPage();
  // initDisplayMode();
  initMergeList();
  initSyncAccount();
  initVconsole();
}

const allUserOptions = ref([...defaultUser]);

// 清除缓存
function clearpart() {
  uni.removeStorageSync("singlePlayerRecord");
  uni.removeStorageSync("lol");
  uni.removeStorageSync("lolOnline");
  uni.removeStorageSync("userHistory");
  uni.removeStorageSync("userHistoryDetails");
}

function clearAll() {
  uni.clearStorage();
  clearHaitunMiniAppSecret();
  haitunMiniAppSecretInput.value = "";
}

// 搜联盟账号池使用情况表格（登录过/已用完，高亮当前账号）
const lesoPoolVisible = ref(false);
const lesoAccountRows = ref([]);
const lesoAccountInput = ref("");
const lesoPasswordInput = ref("");

function refreshLesoAccounts() {
  const status = getLesoAccountStatus();
  const curIdx = getLesoAccountIndex();
  const pool = getLesoAccountPool();
  lesoAccountRows.value = pool.map((name, idx) => {
    const quota = status[name]?.quota;
    const current = idx === curIdx;
    // 同一时间只有一个账号真正处于登录态，其余登录过的账号标记为「待切换」
    let statusText = "未登录";
    if (status[name]?.exhausted) {
      statusText = "已用完";
    } else if (status[name]?.logged) {
      statusText = current ? "已登录" : "待切换";
    }
    return {
      name,
      current,
      status: statusText,
      quotaText: quota ? `${quota.remaining}/${quota.total}` : "--",
    };
  });
}

// 保存新账号
function saveLesoAccount() {
  const account = lesoAccountInput.value.trim();
  const password = lesoPasswordInput.value;
  if (!account) {
    uni.showToast({ title: "请输入账号", icon: "none" });
    return;
  }
  if (!password.trim()) {
    uni.showToast({ title: "请输入密码", icon: "none" });
    return;
  }
  try {
    addLesoAccount(account, password);
    lesoAccountInput.value = "";
    lesoPasswordInput.value = "";
    refreshLesoAccounts();
    getStorageStr();
    uni.showToast({ title: "保存成功", icon: "success" });
  } catch (error) {
    uni.showToast({ title: error?.message || "保存失败", icon: "none" });
  }
}

// 删除账号
function deleteLesoAccount(acc) {
  uni.showModal({
    title: "删除账号",
    content: `确定删除账号 ${acc.name} 吗？`,
    success: ({ confirm }) => {
      if (!confirm) return;
      removeLesoAccount(acc.name);
      refreshLesoAccounts();
      getStorageStr();
      uni.showToast({ title: "删除成功", icon: "success" });
    },
  });
}

// 点击账号行：切到该账号自动登录并查询剩余额度
async function onAccountClick(acc) {
  uni.showLoading({ title: "登录查询中..." });
  try {
    const quota = await lesoSelectPoolAccount(acc.name);
    refreshLesoAccounts();
    uni.showToast({
      title: quota
        ? `${acc.name} 剩余 ${quota.remaining}/${quota.total}`
        : `${acc.name} 未查询到额度`,
      icon: "none",
    });
  } catch (err) {
    console.log("查询账号额度失败", err);
    uni.showToast({
      title: err.message || "登录或查询失败",
      icon: "error",
    });
  } finally {
    uni.hideLoading();
  }
}

// 点击标题：遍历账号池，逐个登录并查询剩余额度（每查完一个立即刷新表格）
async function onPoolTitleClick() {
  const pool = getLesoAccountPool();
  let failCount = 0;
  for (const name of pool) {
    uni.showLoading({ title: `查询 ${name}...` });
    try {
      await lesoSelectPoolAccount(name);
    } catch (err) {
      failCount++;
      console.log("查询账号额度失败", name, err);
    }
    refreshLesoAccounts();
  }
  uni.hideLoading();
  uni.showToast({
    title: failCount ? `查询完成，${failCount} 个失败` : "全部账号查询完成",
    icon: "none",
  });
}

onShow(() => {
  refreshLesoAccounts();
});

// 峡谷查个分（峡谷查个分）账号池：当前登录账号与每日查询额度
const czjPoolVisible = ref(false);
const czjAccountRows = ref([]);
// 已查询到的账号额度，切换账号时不清空
const czjAccountCache = ref({});
// 当前正在签到的账号（单个签到防重复点击）
const czjCheckinAccount = ref("");

const czjAccountInput = ref("");
const czjPasswordInput = ref("");

function saveCzjAccount() {
  const account = czjAccountInput.value.trim();
  const password = czjPasswordInput.value;
  if (!account) {
    uni.showToast({ title: "请输入账号", icon: "none" });
    return;
  }
  if (!password.trim()) {
    uni.showToast({ title: "请输入密码", icon: "none" });
    return;
  }
  addCzjAccount(account, password);
  delete czjAccountCache.value[account];
  czjAccountInput.value = "";
  czjPasswordInput.value = "";
  buildCzjRows(getCzjCurrentAccount(), false);
  getStorageStr();
  uni.showToast({ title: "保存成功", icon: "success" });
}

function deleteCzjAccount(acc) {
  uni.showModal({
    title: "删除账号",
    content: `确定删除账号 ${acc.name} 吗？`,
    success: ({ confirm }) => {
      if (!confirm) return;
      removeCjAccount(acc.name);
      delete czjAccountCache.value[acc.name];
      buildCzjRows(getCzjCurrentAccount(), false);
      getStorageStr();
      uni.showToast({ title: "删除成功", icon: "success" });
    },
  });
}

function buildCzjRows(currentName, currentOk = true) {
  const checking = czjCheckinAccount.value;
  czjAccountRows.value = getCzjAccountPool().map(name => {
    const cache = czjAccountCache.value[name];
    const checkinLoading = name === checking;
    if (isCzjAccountBanned(name)) {
      return {
        name,
        current: name === currentName,
        status: "已封禁",
        quotaText: cache?.quotaText || "--",
        checkinLoading,
      };
    }
    if (name === currentName) {
      return {
        name,
        current: true,
        status: !currentOk ? "未登录" : cache?.exhausted ? "已用完" : "已登录",
        quotaText: cache?.quotaText || "--",
        checkinLoading,
      };
    }
    return {
      name,
      current: false,
      status: cache ? (cache.exhausted ? "已用完" : "待切换") : "未查询",
      quotaText: cache?.quotaText || "--",
      checkinLoading,
    };
  });
}

function showCzjAccountError(name, error) {
  const message = error?.message || "登录或查询失败，请稍后重试";
  uni.showModal({
    title: error?.banned ? "账号已封禁" : "账号查询失败",
    content: error?.banned ? message : `${name}：${message}`,
    showCancel: false,
  });
}

async function refreshCzjAccount(forceLogin = false, onError = null) {
  const currentName = getCzjCurrentAccount();
  if (!currentName) {
    buildCzjRows("", false);
    return false;
  }
  try {
    const res = await (forceLogin ? czjLoginAndMe() : czjMe());
    const user = res?.user ?? {};
    const permission = user.queryPermission ?? user.checkin?.permission;
    const limit = permission?.limit;
    const remaining = permission?.remaining;
    czjAccountCache.value = {
      ...czjAccountCache.value,
      [currentName]: {
        quotaText: limit !== undefined ? `${remaining ?? "--"}/${limit}` : "--",
        exhausted: Number(remaining) === 0,
      },
    };
    buildCzjRows(currentName);
    return true;
  } catch (error) {
    if (onError) onError(error);
    else showCzjAccountError(currentName, error);
    buildCzjRows(currentName, false);
    return false;
  }
}

// 点击账号行：切换为当前账号并重新登录查询
async function onCzjAccountClick(acc) {
  if (!setCzjCurrentAccount(acc.name)) return;
  uni.showLoading({ title: `登录 ${acc.name}...` });
  try {
    const refreshed = await refreshCzjAccount(true);
    if (refreshed) {
      uni.showToast({ title: `${acc.name} 已切换`, icon: "none" });
    }
  } finally {
    uni.hideLoading();
  }
}

// 点击标题：遍历账号池逐个查询额度，最后切回原账号
async function onCzjPoolTitleClick() {
  const accountPool = getCzjAccountPool();
  if (!accountPool.length) {
    buildCzjRows("", false);
    uni.showToast({ title: "请先添加峡谷查个分账号", icon: "none" });
    return;
  }
  const original = getCzjCurrentAccount();
  let failCount = 0;
  const failures = [];
  for (const name of accountPool) {
    uni.showLoading({ title: `查询 ${name}...` });
    if (!setCzjCurrentAccount(name)) continue;
    const collectedError = error => failures.push({ name, error });
    if (!(await refreshCzjAccount(true, collectedError))) {
      failCount++;
      console.log("查询账号额度失败", name);
    }
  }
  setCzjCurrentAccount(original);
  const collectedError = error => failures.push({ name: original, error });
  if (!(await refreshCzjAccount(true, collectedError))) failCount++;
  uni.hideLoading();
  if (failures.length) {
    const uniqueFailures = [
      ...new Map(failures.map(item => [item.name, item])).values(),
    ];
    const allBanned = uniqueFailures.every(item => item.error?.banned);
    uni.showModal({
      title: allBanned ? "账号已封禁" : "账号查询失败",
      content: uniqueFailures
        .map(
          item =>
            `${item.name}：${item.error?.message || "登录或查询失败，请稍后重试"}`,
        )
        .join("\n"),
      showCancel: false,
    });
    return;
  }
  uni.showToast({
    title: failCount ? `查询完成，${failCount} 个失败` : "全部账号查询完成",
    icon: "none",
  });
}

// 默认页面
const pickerRef = ref();
function openRolePick3() {
  pickerRef.value.open();
}
function modeconfirm(e) {
  console.log("默认页面", e);
  uni.setStorageSync("defaultPage", e?.indexs?.[0]);
  defaultPage.value = e?.value?.[0]?.name;
  // mode.value = e.value?.[0]?.value;
  // modeName.value = e.value?.[0]?.label;
  getStorageStr();
}

const defaultPage = ref("查询用户");
function initDefaultPage() {
  const idx = uni.getStorageSync("defaultPage");
  const name = tabList?.[idx]?.name ?? "查询用户";
  defaultPage.value = name;
}

// 接口地址
const pickerRef4 = ref();
// 接口地址下拉项：只展示当前平台/环境可见的地址，但保留原始下标，不能让后面的下标错位
// （存储的 baseUrl 是 baseUrlList 的下标）
const addressColumns = visibleBaseUrlList;
function openRolePick4() {
  pickerRef4.value.open();
}
function modeconfirm4(e) {
  // console.log("接口地址", e);
  const item = e?.value?.[0];
  uni.setStorageSync("baseUrl", String(item?.index ?? e?.indexs?.[0]));
  // 回显带简称（label），纯展示；存储与判断仍用下标/地址名
  baseUrl.value = item?.label ?? item?.name;
  EventBus.emit("updateBaseUrl");
  getStorageStr();
}

const baseUrl = ref("地址1");
function initBaseUrl() {
  // 当前存储的地址若在当前环境被隐藏，getVisibleBaseUrlIndex() 会回退并修正 storage
  const idx = getVisibleBaseUrlIndex();
  baseUrl.value =
    visibleBaseUrlList.find(item => item.index === idx)?.label ??
    visibleBaseUrlList[0]?.label ??
    "地址1";
}

const haitunMiniAppSecretInput = ref("");
let defaultHaitunDirectMode = "0";
// #ifdef APP-PLUS
defaultHaitunDirectMode = "1";
// #endif
const haitunDirectEnabled = !["0", "false", "off", "no"].includes(
  String(
    (import.meta.env && import.meta.env.VITE_HAITUN_WECHAT_CLOUD) ??
      defaultHaitunDirectMode,
  )
    .trim()
    .toLowerCase(),
);
function initHaitunMiniAppSecret() {
  haitunMiniAppSecretInput.value = getHaitunMiniAppSecret();
}
function saveHaitunMiniAppSecret() {
  const secret = haitunMiniAppSecretInput.value.trim();
  if (!secret) {
    uni.showToast({ title: "请输入 AppSecret", icon: "none" });
    return;
  }
  setHaitunMiniAppSecret(secret);
  haitunMiniAppSecretInput.value = secret;
  uni.showToast({ title: "AppSecret 已保存", icon: "success" });
}
function clearHaitunMiniAppSecretInput() {
  uni.showModal({
    title: "清除 AppSecret",
    content: "清除后地址8直连将无法获取微信 access_token。",
    success: ({ confirm }) => {
      if (!confirm) return;
      clearHaitunMiniAppSecret();
      haitunMiniAppSecretInput.value = "";
      uni.showToast({ title: "已清除", icon: "success" });
    },
  });
}

// 吾玩战绩账号池（H5 / APP / 小程序 统一走账号密码登录）
const wuwanWebAccountInput = ref("");
const wuwanWebPasswordInput = ref("");
const wuwanWebTesting = ref(false);
const wuwanWebCheckinAccount = ref("");
const wuwanWebAccountRows = ref([]);
const wuwanWebPoolVisible = ref(false);
const wuwanWebBaseInput = ref("");
function saveWuwanWebBase() {
  setWuwanWebBaseUrl(wuwanWebBaseInput.value);
  wuwanWebBaseInput.value = getWuwanWebBaseUrl();
  buildWuwanWebRows();
  uni.showToast({ title: "地址已保存", icon: "success" });
}
function buildWuwanWebRows() {
  const current = getWuwanWebCurrentAccount();
  const loggedIn = hasWuwanWebAuthToken();
  const checking = wuwanWebCheckinAccount.value;
  wuwanWebAccountRows.value = getWuwanWebAccountPool().map(name => ({
    name,
    current: name === current,
    status:
      name === current && loggedIn
        ? "已登录"
        : name === current
          ? "当前"
          : "待切换",
    checkinLoading: name === checking,
  }));
}

// 同步/导入配置后刷新吾玩设置区，并清理旧会话，避免显示上一个账号的登录态
function refreshWuwanWebSettings({ resetSession = false } = {}) {
  if (resetSession) setWuwanWebBaseUrl(getWuwanWebBaseUrl());
  wuwanWebBaseInput.value = getWuwanWebBaseUrl();
  buildWuwanWebRows();
}

/* 地址9：绩查查账号池（cha.888mb.cn / m.888mb.cn 双线路） */
const jccPoolVisible = ref(false);
const jccAccountRows = ref([]);
const jccAccountInput = ref("");
const jccPasswordInput = ref("");
const jccTesting = ref(false);
const jccCheckinAccount = ref("");

const JCC_CHECKIN_CODE_KEY = "jccCheckinCode";
const jccCheckinCode = ref("");

function initJccCheckinCode() {
  jccCheckinCode.value = uni.getStorageSync(JCC_CHECKIN_CODE_KEY) || "";
}

function saveJccCheckinCode() {
  const code = jccCheckinCode.value.trim();
  uni.setStorageSync(JCC_CHECKIN_CODE_KEY, code);
}

function buildJccRows() {
  const current = getJccCurrentAccount();
  const loggedIn = hasJccToken();
  const checking = jccCheckinAccount.value;
  jccAccountRows.value = getJccAccountPool().map(name => ({
    name,
    current: name === current,
    status:
      name === current && loggedIn
        ? "已登录"
        : name === current
          ? "当前"
          : "待切换",
    checkinLoading: name === checking,
  }));
}

function refreshJccSettings({ resetSession = false } = {}) {
  if (resetSession) clearJccToken(getJccCurrentAccount());
  initJccCheckinCode();
  buildJccRows();
}

function saveJccAccount() {
  try {
    addJccAccount(jccAccountInput.value, jccPasswordInput.value);
    jccAccountInput.value = "";
    jccPasswordInput.value = "";
    buildJccRows();
    getStorageStr();
    uni.showToast({ title: "已保存", icon: "success" });
  } catch (error) {
    uni.showToast({ title: error?.message || "保存失败", icon: "none" });
  }
}

function deleteJccAccount(acc) {
  uni.showModal({
    title: "删除账号",
    content: `确定删除 ${acc.name}？`,
    success: res => {
      if (!res.confirm) return;
      removeJccAccount(acc.name);
      buildJccRows();
      getStorageStr();
    },
  });
}

function onJccAccountClick(acc) {
  if (acc.current) return;
  if (!setJccCurrentAccount(acc.name)) return;
  buildJccRows();
  uni.showToast({ title: `已切换到 ${acc.name}`, icon: "success" });
}

async function testJccLogin() {
  jccTesting.value = true;
  try {
    const result = await jccLogin({ account: getJccCurrentAccount() });
    if (result?.success) uni.showToast({ title: "登录成功", icon: "success" });
  } catch (error) {
    const message = error?.message || "登录失败";
    if (message.length > 18) {
      uni.showModal({ title: "登录失败", content: message, showCancel: false });
    } else {
      uni.showToast({ title: message, icon: "none" });
    }
  } finally {
    jccTesting.value = false;
    buildJccRows();
  }
}

// 每日签到（绩查查）：单个账号签到
async function checkinJccAccount(acc) {
  const targetAccount = acc?.name;
  if (!targetAccount) return;
  if (jccCheckinAccount.value) return; // 防止重复点击

  const code = jccCheckinCode.value.trim();
  if (!code) {
    uni.showToast({ title: "请先输入签到口令", icon: "none" });
    return;
  }
  saveJccCheckinCode();

  jccCheckinAccount.value = targetAccount;
  buildJccRows();
  uni.showLoading({ title: `签到 ${targetAccount}...` });

  const originalAccount = getJccCurrentAccount();
  try {
    if (targetAccount !== originalAccount) {
      setJccCurrentAccount(targetAccount);
    }
    try {
      await jccCheckin(code);
      uni.showToast({ title: "签到成功", icon: "success" });
    } catch (error) {
      const errMsg = error?.message || "签到失败";
      const alreadyCheckedIn = /已签到|已领取|重复签到|今天已经签到/.test(
        errMsg,
      );
      if (alreadyCheckedIn) {
        uni.showToast({ title: "今日已签到", icon: "success" });
      } else if (errMsg.length > 18) {
        uni.showModal({
          title: "签到失败",
          content: errMsg,
          showCancel: false,
        });
      } else {
        uni.showToast({ title: errMsg, icon: "none" });
      }
    } finally {
      if (targetAccount !== originalAccount && originalAccount) {
        setJccCurrentAccount(originalAccount);
      }
    }
  } finally {
    jccCheckinAccount.value = "";
    buildJccRows();
    uni.hideLoading();
  }
}

/* 地址10：WeGame Cookie 配置 */
const wegamePoolVisible = ref(false);
const wegameCookieInput = ref("");
const wegameDefaultAreaInput = ref("");
const wegameTesting = ref(false);
const wegameTestResult = ref(null);

function initWegameConfig() {
  wegameCookieInput.value = uni.getStorageSync("wegameCookie") || "";
  wegameDefaultAreaInput.value = uni.getStorageSync("wegameDefaultArea") || "1";
}

function saveWegameCookie() {
  const cookie = wegameCookieInput.value.trim();
  uni.setStorageSync("wegameCookie", cookie);
  uni.showToast({ title: "已保存", icon: "success" });
  getStorageStr();
}

function saveWegameDefaultArea() {
  const area = wegameDefaultAreaInput.value.trim();
  uni.setStorageSync("wegameDefaultArea", area || "1");
}

function clearWegameCookie() {
  wegameCookieInput.value = "";
  uni.removeStorageSync("wegameCookie");
  uni.showToast({ title: "已清除", icon: "none" });
  getStorageStr();
}

async function testWegameCookie() {
  // 先保存再测试
  saveWegameCookie();
  saveWegameDefaultArea();
  wegameTesting.value = true;
  wegameTestResult.value = null;
  try {
    const { verifyWegameCookie } = await import("@/api/wegameAdapter");
    const result = await verifyWegameCookie();
    wegameTestResult.value = result;
    if (result.valid) {
      uni.showToast({ title: "连接成功", icon: "success" });
    } else {
      uni.showToast({ title: result.message || "连接失败", icon: "none" });
    }
  } catch (error) {
    wegameTestResult.value = { valid: false, message: error?.message || "测试失败" };
    uni.showToast({ title: error?.message || "测试失败", icon: "none" });
  } finally {
    wegameTesting.value = false;
  }
}

function saveWuwanWebAccount() {
  try {
    addWuwanWebAccount(wuwanWebAccountInput.value, wuwanWebPasswordInput.value);
    wuwanWebAccountInput.value = "";
    wuwanWebPasswordInput.value = "";
    buildWuwanWebRows();
    uni.showToast({ title: "已保存", icon: "success" });
  } catch (error) {
    uni.showToast({ title: error?.message || "保存失败", icon: "none" });
  }
}
function deleteWuwanWebAccount(acc) {
  uni.showModal({
    title: "删除账号",
    content: `确定删除 ${acc.name}？`,
    success: res => {
      if (!res.confirm) return;
      removeWuwanWebAccount(acc.name);
      buildWuwanWebRows();
    },
  });
}
function onWuwanWebAccountClick(acc) {
  if (acc.current) return;
  setWuwanWebCurrentAccount(acc.name);
  buildWuwanWebRows();
  uni.showToast({ title: `已切换到 ${acc.name}`, icon: "success" });
}
async function testWuwanWebLogin() {
  wuwanWebTesting.value = true;
  try {
    const result = await wuwanWebLogin({
      account: getWuwanWebCurrentAccount(),
    });
    if (result?.needCaptcha) {
      // 用户主动取消滑块 → 轻提示，可重新点击
      if (result.userCancelled) {
        uni.showToast({
          title: result.message || "滑块验证已取消",
          icon: "none",
        });
        return;
      }
      // 滑块验证失败或超时 → 展示提示
      const level = result.riskLevel ? `（风险等级：${result.riskLevel}）` : "";
      uni.showModal({
        title: "滑块验证未通过",
        content:
          `服务端判定当前网络环境风险较高${level}，把无感验证升级成了滑块验证。` +
          (result.message ? `\n${result.message}` : "") +
          "\n\n请关闭代理/VPN 后重试；若宽带 IP 已被临时风控，可重启光猫换 IP 或改用手机热点。",
        showCancel: false,
      });
    } else {
      uni.showToast({ title: "登录成功", icon: "success" });
    }
  } catch (error) {
    const message = error?.message || "登录失败";
    // 真机上看不到 console，把网络层原始 errMsg（如 url not in domain list）一起弹出来
    const detail = error?.detail ? `\n\n技术细节：${error.detail}` : "";
    if (error?.code === "WUWAN_ORIGIN_DENIED") {
      uni.showModal({
        title: "接口来源被拒绝",
        content: `${message}${detail}`,
        showCancel: false,
      });
      return;
    }
    // 网络/网关类错误信息较长，Toast 会截断，改用弹窗完整展示
    if (message.length > 18)
      uni.showModal({
        title: "登录失败",
        content: `${message}${detail}`,
        showCancel: false,
      });
    else uni.showToast({ title: message, icon: "none" });
  } finally {
    wuwanWebTesting.value = false;
    buildWuwanWebRows();
  }
}

// 每日签到（吾玩战绩网页端）：单个账号签到
async function checkinWuwanWebAccount(acc) {
  const targetAccount = acc?.name;
  if (!targetAccount) return;
  if (wuwanWebCheckinAccount.value) return; // 防止重复点击

  wuwanWebCheckinAccount.value = targetAccount;
  buildWuwanWebRows();
  try {
    // 切换到目标账号并签到
    const originalAccount = getWuwanWebCurrentAccount();
    if (targetAccount !== originalAccount) {
      setWuwanWebCurrentAccount(targetAccount);
    }
    try {
      const res = await wuwanWebCheckin();
      // 被风控拦截，需要滑块验证
      if (res?.needCaptcha) {
        if (res.userCancelled) {
          uni.showToast({
            title: res.message || "滑块验证已取消",
            icon: "none",
          });
          return;
        }
        const level = res.riskLevel ? `（风险等级：${res.riskLevel}）` : "";
        uni.showModal({
          title: "滑块验证未通过",
          content:
            `服务端判定当前网络环境风险较高${level}，把无感验证升级成了滑块验证。` +
            (res.message ? `\n${res.message}` : "") +
            "\n\n请关闭代理/VPN 后重试；若宽带 IP 已被临时风控，可重启光猫换 IP 或改用手机热点。",
          showCancel: false,
        });
        return;
      }
      const alreadyCheckedIn =
        res?.data?.alreadyCheckedIn ||
        /已签到|已领取|重复签到/.test(
          String(res?.message || res?.data?.message || ""),
        );
      uni.showToast({
        title: alreadyCheckedIn ? "今日已签到" : "签到成功",
        icon: "success",
      });
    } catch (error) {
      const errMsg = error?.message || "签到失败";
      if (errMsg.length > 18) {
        uni.showModal({
          title: "签到失败",
          content: errMsg,
          showCancel: false,
        });
      } else {
        uni.showToast({ title: errMsg, icon: "none" });
      }
    } finally {
      // 恢复原来的当前账号
      if (targetAccount !== originalAccount && originalAccount) {
        setWuwanWebCurrentAccount(originalAccount);
      }
    }
  } finally {
    wuwanWebCheckinAccount.value = "";
    buildWuwanWebRows();
  }
}

// vConsole / 调试模式开关（统一走 @/utils/debugConsole）
// H5、App：加载 vConsole 悬浮球；微信小程序：打开官方调试模式。
// 三端都会把 uni.request 的 url、入参、返回值打到日志里，方便排查接口。
const vconsoleEnabled = ref(false);

function onVconsoleChange(val) {
  setDebugEnabled(!!val);
}

function initVconsole() {
  vconsoleEnabled.value = isDebugEnabled();
  // 进设置页时按保存的状态再应用一次（App/小程序冷启动不会自动加载 vConsole）
  applyDebugSetting();
}

// 接口日志：三端通用，App/小程序看不到 vConsole 时靠它排查请求
const debugLogHint = ref("查看最近请求的地址、入参和返回值");
function openDebugLogs() {
  uni.navigateTo({ url: "/pages/debug/index" });
}

// 批量查询的召唤师表格：昵称 / 显示 / 删除
const tableUsers = ref([]);
// 表格默认收起，点击标题展开
const tableVisible = ref(false);

function readJsonStorage(key, fallback = []) {
  try {
    const raw = uni.getStorageSync(key);
    if (raw && Array.isArray(JSON.parse(raw))) {
      return JSON.parse(raw);
    }
  } catch (error) {
    console.log(key + " 解析报错", error);
  }
  return fallback;
}

function initUserOptions() {
  // 合并下拉等处还在用的全量账号池
  const userListArr = readJsonStorage("userList");
  allUserOptions.value = [...defaultUser, ...userListArr];
}

function initUserTable() {
  const pool = readJsonStorage("userList");
  // 可见名单独立于勾选名单；没配置过时默认全部显示
  const rawVisible = uni.getStorageSync("batchVisibleUserList");
  const visibleList = rawVisible
    ? readJsonStorage("batchVisibleUserList")
    : null;
  tableUsers.value = [...defaultUser, ...pool].map(u => ({
    ...u,
    visible: visibleList ? visibleList.includes(u.value) : true,
  }));
}

// 显示开关：只控制批量查询下拉的 options，不影响勾选状态
// 整格点击由 toggleRowVisible 接管，开关本身只做展示（拿不到点击时也不影响切换）
function toggleRowVisible(row) {
  row.visible = !row.visible;
  onVisibleChange(row);
}

function onVisibleChange(row) {
  let visibleList = readJsonStorage("batchVisibleUserList", null);
  if (!Array.isArray(visibleList)) {
    // 首次切换：以“全部可见”为基数做增减
    visibleList = readJsonStorage("userList").map(v => v.value);
  }
  visibleList = row.visible
    ? [...new Set([...visibleList, row.value])]
    : visibleList.filter(v => v !== row.value);
  uni.setStorageSync("batchVisibleUserList", JSON.stringify(visibleList));
  EventBus.emit("updateOption");
  getStorageStr();
}

// 删除：从账号池、勾选名单、显示名单里一并移除
function deleteUser(index) {
  const row = tableUsers.value[index];
  if (!row) return;
  const pool = readJsonStorage("userList").filter(v => v.value !== row.value);
  uni.setStorageSync("userList", JSON.stringify(pool));
  const selected = readJsonStorage("selectedUserList").filter(
    v => v !== row.value,
  );
  uni.setStorageSync("selectedUserList", JSON.stringify(selected));
  const visibleList = readJsonStorage("batchVisibleUserList", null);
  if (Array.isArray(visibleList)) {
    uni.setStorageSync(
      "batchVisibleUserList",
      JSON.stringify(visibleList.filter(v => v !== row.value)),
    );
  }
  uni.showToast({ title: "已删除", icon: "success" });
  EventBus.emit("updateOption");
  initUserTable();
  getStorageStr();
}

/* ------------------------------------------------------------------ */
/* 昵称复制（昵称#标签）+ 长按拖拽排序                                */
/* ------------------------------------------------------------------ */

// 拖拽中的行下标，-1 表示当前没有拖拽
const draggingIndex = ref(-1);
// 拖拽时锁掉页面滚动（小程序端需要 page-meta 才能生效）
const pageMetaStyle = ref("");

// 长按判定时长（毫秒）：超过即进入拖拽态
const LONG_PRESS_DELAY = 320;
// 手指位移超过该值认为是在滚动页面，取消长按
const MOVE_THRESHOLD = 8;

let pressTimer = null;
let pressInfo = null; // { index, startX, startY, moved, longPressed }
// { startIndex, index }：startIndex 是按下时的原始下标（换算基准，全程不变），
// index 是拖拽中该行当前所在下标（只用于高亮）
let dragInfo = null;
let lastTouchAt = 0; // 最近一次触摸时间，用来忽略触摸带来的兼容 mouse 事件
let lastDragEndAt = 0; // 最近一次拖拽结束时间，避免松手时误触发复制
let tipTimer = null; // 「已复制」提示的复位定时器
const copiedTip = ref(""); // 当前显示「已复制」的行的 value
const dragRowHeight = ref(44); // 行高（px），拖拽换位时按位移换算目标下标

/** 复制昵称+标签，如 SE#47151 */
function copyRowNickname(row) {
  if (!row) return;
  // 刚结束拖拽时手指抬起会补一个 click，这里忽略
  if (Date.now() - lastDragEndAt < 300) return;
  const text = row.value || `${row.label || ""}#${row.tagLine || ""}`;
  if (!text || text === "#") {
    uni.showToast({ title: "没有可复制的内容", icon: "none" });
    return;
  }
  uni.setClipboardData({
    data: text,
    success: () => {
      // 昵称列的提示标签短暂切成「已复制」
      copiedTip.value = text;
      clearTimeout(tipTimer);
      tipTimer = setTimeout(() => {
        copiedTip.value = "";
      }, 1600);
      uni.showToast({ title: `已复制 ${text}`, icon: "none" });
    },
    fail: () => {
      uni.showToast({ title: "复制失败", icon: "none" });
    },
  });
}

/** 取事件坐标（兼容 touch / mouse） */
function getEventPoint(e) {
  if (!e) return null;
  if (e.touches && e.touches.length) return e.touches[0];
  if (e.changedTouches && e.changedTouches.length) return e.changedTouches[0];
  return e;
}

/** 开始一次按压：短按=复制昵称，长按=进入拖拽 */
function startPress(index, e) {
  const point = getEventPoint(e);
  if (!point) return;
  pressInfo = {
    index,
    startX: point.clientX ?? 0,
    startY: point.clientY ?? 0,
    moved: false,
    longPressed: false,
  };
  clearTimeout(pressTimer);
  pressTimer = setTimeout(() => {
    if (!pressInfo || pressInfo.moved) return;
    pressInfo.longPressed = true;
    beginDrag(index);
  }, LONG_PRESS_DELAY);
}

function onRowPressStart(row, index, e) {
  lastTouchAt = Date.now();
  startPress(index, e);
}

function onRowMouseDown(row, index, e) {
  // 触摸设备会补发兼容 mouse 事件，忽略
  if (Date.now() - lastTouchAt < 700) return;
  startPress(index, e);
}

function onRowPressMove(e) {
  if (!pressInfo) return;
  const point = getEventPoint(e);
  if (!point) return;
  const dy = (point.clientY ?? 0) - pressInfo.startY;
  const dx = (point.clientX ?? 0) - pressInfo.startX;
  if (!pressInfo.longPressed) {
    // 还没到长按时间：位移大就认为是滚动页面，取消长按
    if (Math.abs(dy) > MOVE_THRESHOLD || Math.abs(dx) > MOVE_THRESHOLD) {
      pressInfo.moved = true;
      clearTimeout(pressTimer);
    }
    return;
  }
  // 拖拽中：H5 需要阻止页面跟着滚动
  if (e && typeof e.preventDefault === "function") e.preventDefault();
  updateDrag(dy);
}

function onRowMouseMove(e) {
  if (Date.now() - lastTouchAt < 700) return;
  onRowPressMove(e);
}

function onRowPressEnd(e) {
  clearTimeout(pressTimer);
  const wasDragging = pressInfo?.longPressed;
  pressInfo = null;
  if (wasDragging) finishDrag();
}

function onRowMouseUp(e) {
  if (Date.now() - lastTouchAt < 700) return;
  onRowPressEnd(e);
}

/** 进入拖拽态 */
function beginDrag(index) {
  dragInfo = { startIndex: index, index };
  draggingIndex.value = index;
  pageMetaStyle.value = "overflow: hidden;";
  // #ifndef H5
  try {
    uni.vibrateShort({ type: "light" });
  } catch (error) {
    /* ignore */
  }
  // #endif
}

/** 按手指位移把行换到新的位置 */
function updateDrag(dy) {
  if (!dragInfo) return;
  const height = dragRowHeight.value || 44;
  // dy 是相对按下点的累计位移，必须基于「起点下标」换算。
  // 若拿 dragInfo.index 当基准，每移动一次都会把累计位移重新加一遍，
  // 位移被反复叠加，行会瞬间窜到列表最上/最下。
  const offset = Math.round(dy / height);
  const from = dragInfo.index;
  const to = Math.max(
    0,
    Math.min(tableUsers.value.length - 1, dragInfo.startIndex + offset),
  );
  if (to === from) return;
  const list = [...tableUsers.value];
  const [item] = list.splice(from, 1);
  list.splice(to, 0, item);
  tableUsers.value = list;
  dragInfo.index = to;
  draggingIndex.value = to;
}

/** 结束拖拽：把新顺序写回账号池 */
function finishDrag() {
  lastDragEndAt = Date.now();
  draggingIndex.value = -1;
  pageMetaStyle.value = "";
  dragInfo = null;
  persistUserOrder();
  EventBus.emit("updateOption");
  uni.showToast({ title: "顺序已保存", icon: "none" });
}

/**
 * 把表格顺序写回 userList（首页批量查询的下拉 options 按 userList 顺序渲染）
 * 同时把勾选名单的顺序一起对齐，不影响勾选状态
 */
function persistUserOrder() {
  const order = tableUsers.value.map(u => u.value);
  const pool = readJsonStorage("userList");
  const map = new Map(pool.map(u => [u.value, u]));
  const next = [];
  order.forEach(value => {
    const item = map.get(value);
    if (item) {
      next.push(item);
      map.delete(value);
    }
  });
  // 不在表格里的账号保持原顺序跟在后面
  map.forEach(item => next.push(item));
  uni.setStorageSync("userList", JSON.stringify(next));

  const selected = readJsonStorage("selectedUserList");
  if (Array.isArray(selected) && selected.length) {
    const nextSelected = [];
    order.forEach(value => {
      if (selected.includes(value)) nextSelected.push(value);
    });
    selected.forEach(value => {
      if (!nextSelected.includes(value)) nextSelected.push(value);
    });
    uni.setStorageSync("selectedUserList", JSON.stringify(nextSelected));
  }
}

/** 量一次数据行高度，用于拖拽时按位移换算目标下标 */
function measureRowHeight() {
  const instance = getCurrentInstance();
  if (!instance) return;
  uni
    .createSelectorQuery()
    .in(instance)
    .select(".table-body-row")
    .boundingClientRect(rect => {
      if (rect && rect.height > 0) dragRowHeight.value = rect.height;
    })
    .exec();
}

watch(tableVisible, visible => {
  if (visible) {
    nextTick(() => measureRowHeight());
  } else {
    clearTimeout(pressTimer);
    pressInfo = null;
    dragInfo = null;
    draggingIndex.value = -1;
    pageMetaStyle.value = "";
  }
});

onBeforeUnmount(() => {
  clearTimeout(pressTimer);
  clearTimeout(tipTimer);
  pageMetaStyle.value = "";
});

onMounted(() => {
  getStorageStr();
});

// 本地缓存的导入和导出
const cacheVisible = ref(false);
const storageStr = ref("");
function buildStorageSnapshot() {
  return {
    baseUrl: uni.getStorageSync("baseUrl"),
    selectedUserList: uni.getStorageSync("selectedUserList"),
    defaultPage: uni.getStorageSync("defaultPage"),
    userList: uni.getStorageSync("userList"),
    batchVisibleUserList: uni.getStorageSync("batchVisibleUserList"),
    mergeList: uni.getStorageSync("mergeList"),
    czjAccountPool: uni.getStorageSync("czjAccountPool"),
    czjCheckinCode: uni.getStorageSync("czjCheckinCode"),
    lesoAccountPool: uni.getStorageSync("lesoAccountPool"),
    lesoAccountIndex: uni.getStorageSync("lesoAccountIndex"),
    wuwanWebBaseUrl: uni.getStorageSync("wuwanWebBaseUrl"),
    wuwanWebAccountPool: uni.getStorageSync("wuwanWebAccountPool"),
    wuwanWebAccountIndex: uni.getStorageSync("wuwanWebAccountIndex"),
    jccAccountPool: uni.getStorageSync("jccAccountPool"),
    jccAccountIndex: uni.getStorageSync("jccAccountIndex"),
    jccCheckinCode: uni.getStorageSync("jccCheckinCode"),
  };
}

function getStorageStr() {
  storageStr.value = JSON.stringify(buildStorageSnapshot());
}

function buildCloudStorageSnapshot() {
  const storageObj = buildStorageSnapshot();
  // #ifdef MP-WEIXIN || APP-PLUS
  storageObj.haitunMiniAppSecret = getHaitunMiniAppSecret();
  // #endif
  return storageObj;
}

function applyStorageSnapshot(storageObj) {
  Object.keys(storageObj).forEach(key => {
    if (key === "haitunMiniAppSecret") return;
    uni.setStorageSync(key, storageObj[key]);
  });
  // #ifdef MP-WEIXIN || APP-PLUS
  if (Object.prototype.hasOwnProperty.call(storageObj, "haitunMiniAppSecret")) {
    setHaitunMiniAppSecret(storageObj.haitunMiniAppSecret);
  }
  initHaitunMiniAppSecret();
  // #endif
}

function importStorage() {
  try {
    const storageObj = JSON.parse(storageStr.value);
    applyStorageSnapshot(storageObj);
    EventBus.emit("updateOption");
    init();
    refreshLesoAccounts();
    refreshWuwanWebSettings({ resetSession: true });
    refreshJccSettings({ resetSession: true });
    uni.showToast({
      title: "导入成功",
      icon: "success",
    });
  } catch (error) {
    console.log("Error: ", error);

    uni.showToast({
      title: "导入失败",
      icon: "error",
    });
  }
}
function exportStorage() {
  uni.setClipboardData({
    data: storageStr.value,
    success: () => {
      uni.showToast({
        title: "复制成功",
        icon: "success",
      });
    },
    fail: err => {
      console.error("复制失败:", err);
      uni.showToast({
        title: "复制失败",
        icon: "error",
      });
    },
  });
}

const mergeList = ref([
  { source: "", sourceName: "", target: "", targetName: "", enabled: true },
]);
const mergeVisible = ref(false);

function addLine() {
  mergeList.value.push({
    source: "",
    sourceName: "",
    target: "",
    targetName: "",
    enabled: true,
  });
}

function deleteLine(index) {
  mergeList.value.splice(index, 1);
}

function saveLine() {
  uni.setStorageSync("mergeList", JSON.stringify(mergeList.value));
  getStorageStr();
}

function initMergeList() {
  const mergeListStr = uni.getStorageSync("mergeList");
  try {
    if (mergeListStr && Array.isArray(JSON.parse(mergeListStr))) {
      const mergeListArr = JSON.parse(mergeListStr);
      mergeList.value = mergeListArr.map(v => {
        let sourceName = v.sourceName;
        if (!sourceName) {
          sourceName = allUserOptions.value.find(
            x => x.value === v.source,
          )?.label;
        }

        let targetName = v.targetName;
        if (!targetName) {
          targetName = allUserOptions.value.find(
            x => x.value === v.target,
          )?.label;
        }

        return {
          ...v,
          enabled: v.enabled !== false,
          sourceName,
          targetName,
        };
      });
    }
  } catch (error) {
    console.log("合并数据有问题", error);
  }
}

const pickerMergeRef = ref();
const mergeInput = ref({});
function openMergePick(type, index) {
  mergeInput.value = {
    type,
    index,
    name: `${type}Name`,
  };
  pickerMergeRef.value.open();
}

function mergeConfirm(e) {
  console.log("选择合并", e);
  const index = mergeInput.value.index;
  const type = mergeInput.value.type;
  const name = mergeInput.value.name;
  const confirmDate = e.value?.[0];
  mergeList.value[index][type] = confirmDate?.value;
  mergeList.value[index][name] = confirmDate?.label;
}

const activeTab = ref(0);
function changtab(item) {
  console.log("item", item);
  activeTab.value = item.index;
}
const tabAccountList = [
  {
    name: "同步账号",
    value: "synchronous",
  },
];

// 每日签到（峡谷查个分）—— 单个账号签到
const CZJ_CHECKIN_CODE_KEY = "czjCheckinCode";
const checkinCode = ref("");

function initCheckinCode() {
  checkinCode.value = uni.getStorageSync(CZJ_CHECKIN_CODE_KEY) || "";
}

function saveCheckinCode() {
  const code = checkinCode.value.trim();
  uni.setStorageSync(CZJ_CHECKIN_CODE_KEY, code);
}

async function checkinCzjAccount(acc) {
  const targetAccount = acc?.name;
  if (!targetAccount) return;
  if (czjCheckinAccount.value) return; // 防止重复点击

  const code = checkinCode.value.trim();
  if (!code) {
    uni.showToast({ title: "请先输入签到口令", icon: "none" });
    return;
  }
  saveCheckinCode();

  czjCheckinAccount.value = targetAccount;
  buildCzjRows();
  uni.showLoading({ title: `签到 ${targetAccount}...` });

  const originalAccount = getCzjCurrentAccount();
  try {
    if (targetAccount !== originalAccount) {
      setCzjCurrentAccount(targetAccount);
    }
    try {
      const res = await czjCheckin(code);
      const alreadyCheckedIn =
        res?.data?.alreadyCheckedIn ||
        /已签到|已领取|重复签到/.test(
          String(res?.message || res?.data?.message || ""),
        );
      uni.showToast({
        title: alreadyCheckedIn ? "今日已签到" : "签到成功",
        icon: "success",
      });
    } catch (error) {
      const errMsg = error?.message || "签到失败";
      if (errMsg.length > 18) {
        uni.showModal({
          title: "签到失败",
          content: errMsg,
          showCancel: false,
        });
      } else {
        uni.showToast({ title: errMsg, icon: "none" });
      }
    } finally {
      if (targetAccount !== originalAccount && originalAccount) {
        setCzjCurrentAccount(originalAccount);
      }
    }
  } finally {
    czjCheckinAccount.value = "";
    buildCzjRows();
    uni.hideLoading();
  }
}

// 同步账号
const captchaBase64 = ref("");

function getBspappErrorMessage(res, fallback = "操作失败，请稍后重试") {
  const data = res?.data ?? res ?? {};
  return (
    data.message ||
    data.msg ||
    data.error?.message ||
    data.result?.message ||
    fallback
  );
}

function showBspappError(res, fallback) {
  uni.showModal({
    title: "操作失败",
    content: String(getBspappErrorMessage(res, fallback)),
    showCancel: false,
  });
}

// 获取验证码
function queryCaptcha(action) {
  loading.value = true;
  getBspapp({
    action,
    params: {
      deviceId: deviceId.value,
      scene: "register",
    },
  })
    .then(res => {
      console.log("验证码2", res);
      if (res.data?.captchaBase64) {
        captchaBase64.value = res.data.captchaBase64;
      } else {
        showBspappError(res, "获取验证码失败");
      }
    })
    .catch(error => {
      showBspappError(error, "获取验证码失败");
    })
    .finally(() => {
      loading.value = false;
    });
}
onMounted(() => {
  getDeviceId();
});

const deviceId = ref();
function getDeviceId() {
  let deviceIdStr = uni.getStorageSync("deviceId");
  if (!deviceIdStr) {
    deviceIdStr = getGuid();
    uni.setStorageSync("deviceId", deviceIdStr);
  }
  deviceId.value = deviceIdStr;
}

// 同步账号登录
const syncUsername = ref("");
const syncUsernameLogged = ref("");
const captcha = ref("");
const loading = ref(false);

function initSyncAccount() {
  syncUsernameLogged.value = uni.getStorageSync("syncUserName");
}
// 注册
function syncRegister() {
  loading.value = true;
  getBspapp({
    action: "register",
    params: {
      captcha: captcha.value,
      deviceId: deviceId.value,
      id: deviceId.value,
      username: syncUsername.value,
      password: "123456",
      scene: "register",
    },
  })
    .then(res => {
      console.log("注册后", res);
      if (res.data?.result?.code === 0) {
        uni.showToast({
          title: "注册成功",
          icon: "success",
        });
        syncUsernameLogged.value = res.data?.result?.username;
        uni.setStorageSync("syncToken", res.data?.result?.token);
        uni.setStorageSync("syncUserName", res.data?.result?.username);
        getStorageStr();
      } else {
        showBspappError(res, "注册失败");
      }
    })
    .catch(error => {
      showBspappError(error, "注册失败");
    })
    .finally(() => {
      loading.value = false;
    });
}
// 登录
function syncLoginIN() {
  loading.value = true;
  let loginOk = false;
  getBspapp({
    action: "login",
    params: {
      username: syncUsername.value,
      password: "123456",
    },
  })
    .then(res => {
      console.log("登陆后", res);
      const data = res.data;
      if (data?.code === 0) {
        uni.showToast({
          title: "登陆成功",
          icon: "success",
        });
        syncUsernameLogged.value = data?.userInfo?.username;
        uni.setStorageSync("syncToken", data?.token);
        uni.setStorageSync("syncUserName", data?.userInfo?.username);
        // 登录成功后自动触发一次云端同步
        loginOk = true;
        synchronous();
      } else {
        showBspappError(res, "登录失败");
      }
    })
    .catch(error => {
      showBspappError(error, "登录失败");
    })
    .finally(() => {
      // 同步函数会自行管理 loading，仅在未触发同步时重置
      if (!loginOk) loading.value = false;
    });
}

// 退出登录
function logout() {
  loading.value = true;
  getBspapp({
    action: "logout",
    uniIdToken: uni.getStorageSync("syncToken"),
  })
    .then(res => {
      console.log("退出登录", res);
      if (res.data?.code === 0) {
        uni.showToast({
          title: "退出登录成功！",
          icon: "success",
        });
        syncUsernameLogged.value = "";
        uni.removeStorageSync("syncToken");
        uni.removeStorageSync("syncUserName");
      } else {
        showBspappError(res, "退出登录失败");
      }
    })
    .catch(error => {
      showBspappError(error, "退出登录失败");
    })
    .finally(() => {
      loading.value = false;
    });
}

// 同步
function synchronous() {
  loading.value = true;
  getBspapp({
    action: "getUserInfo",
    params: {
      field: ["config_data"],
    },
    uniIdToken: uni.getStorageSync("syncToken"),
  })
    .then(res => {
      console.log("同步后", res);
      if (res.data?.code === 0) {
        const config_data = res.data?.userInfo?.config_data;
        if (config_data) {
          try {
            const storageObj = JSON.parse(config_data);
            applyStorageSnapshot(storageObj);
            getStorageStr();
            EventBus.emit("updateOption");
            init();
            buildCzjRows(getCzjCurrentAccount(), false);
            refreshLesoAccounts();
            refreshWuwanWebSettings({ resetSession: true });
            refreshJccSettings({ resetSession: true });
            uni.showToast({
              title: "同步成功",
              icon: "success",
            });
          } catch (error) {
            console.log("Error: ", error);
            showBspappError(error, "同步失败");
          }
        } else {
          showBspappError(res, "没有可同步的云端数据");
        }
      } else {
        showBspappError(res, "同步失败");
      }
    })
    .catch(error => {
      showBspappError(error, "同步失败");
    })
    .finally(() => {
      loading.value = false;
    });
}

// 备份
function backups() {
  getStorageStr();
  loading.value = true;
  const configData = JSON.stringify(buildCloudStorageSnapshot());
  getBspapp({
    action: "updateUser",
    params: {
      config_data: configData,
    },
    uniIdToken: uni.getStorageSync("syncToken"),
  })
    .then(res => {
      console.log("备份", res);
      if (res.data?.code === 0) {
        uni.showToast({
          title: "备份到云端成功！",
          icon: "success",
        });
      } else {
        showBspappError(res, "备份失败");
      }
    })
    .catch(error => {
      showBspappError(error, "备份失败");
    })
    .finally(() => {
      loading.value = false;
    });
}
</script>

<style scoped>
.settings-page {
  box-sizing: border-box;
  padding: 24px 20px 40px;
  color: #0f172a;
  background: #f8fafc;
}

.settings-title-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.settings-version {
  font-size: 12px;
  line-height: 18px;
  color: #94a3b8;
}

.settings-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 2px;
}

.settings-header-copy {
  flex: 1;
  min-width: 0;
}

/* 回到主页：蓝色渐变胶囊 + 内高光，按下时轻微回弹 */
.home-entry {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 13px 7px 8px;
  border-radius: 999px;
  background: linear-gradient(135deg, #3b82f6 0%, #4f46e5 100%);
  box-shadow:
    0 6px 16px -6px rgba(37, 99, 235, 0.55),
    inset 0 1px 0 rgba(255, 255, 255, 0.22);
  transition:
    transform 0.16s ease,
    box-shadow 0.16s ease;
}

.home-entry-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.2);
}

.home-entry-text {
  font-size: 13px;
  font-weight: 600;
  line-height: 18px;
  color: #ffffff;
  letter-spacing: 0.3px;
}

.settings-title {
  display: block;
  font-size: 24px;
  font-weight: 600;
  line-height: 32px;
  color: #0f172a;
}

.settings-subtitle {
  display: block;
  margin-top: 5px;
  font-size: 13px;
  line-height: 20px;
  color: #64748b;
}

.settings-section {
  margin-top: 24px;
}

.settings-section-last {
  margin-bottom: 8px;
}

.section-label {
  display: block;
  padding: 0 16px 8px;
  font-size: 12px;
  font-weight: 600;
  line-height: 18px;
  color: #64748b;
}

.settings-list {
  overflow: hidden;
  border-top: 1px solid #e2e8f0;
  border-bottom: 1px solid #e2e8f0;
  background: #ffffff;
}

.collapse-trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 58px;
  padding: 0 16px;
}

.trigger-copy {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.trigger-title {
  font-size: 15px;
  font-weight: 600;
  line-height: 22px;
  color: #0f172a;
}

.pool-title-action {
  align-self: flex-start;
  display: inline-block;
}

.trigger-hint {
  margin-top: 1px;
  overflow: hidden;
  font-size: 12px;
  line-height: 18px;
  color: #94a3b8;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.expand-area {
  padding: 0 16px 16px;
}

.changelog-area {
  border-top: 1px solid #f1f5f9;
  padding-top: 12px;
}

.changelog-item + .changelog-item {
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid #f1f5f9;
}

.changelog-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.changelog-version {
  font-size: 13px;
  font-weight: 600;
  color: #1d4ed8;
}

.changelog-date {
  font-size: 12px;
  color: #94a3b8;
}

.changelog-line {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 6px;
}

.changelog-dot {
  flex-shrink: 0;
  font-size: 13px;
  line-height: 20px;
  color: #64748b;
}

.changelog-text {
  flex: 1;
  font-size: 13px;
  line-height: 20px;
  color: #334155;
  word-break: break-all;
}

.table-header {
  color: #64748b;
  background: #f8fafc;
}

.table-row {
  display: flex;
  align-items: center;
  min-height: 44px;
  font-size: 13px;
  border-bottom: 1px solid #f1f5f9;
}

.table-header.table-row {
  min-height: 36px;
  padding: 0 8px;
  font-size: 12px;
  border-radius: 4px;
}

.table-name {
  display: flex;
  align-items: center;
  min-width: 0;
  color: #334155;
}
.table-name-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 昵称列的复制提示标签 */
.name-tip {
  flex: 0 0 auto;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  background: #eff6ff;
  color: #2563eb;
  font-size: 10px;
  line-height: 16px;
}
.name-tip-done {
  background: #dcfce7;
  color: #16a34a;
}
.table-body-row {
  transition: background-color 0.15s ease;
}
.table-row-dragging {
  background: #eff6ff;
  box-shadow: 0 2px 10px rgba(59, 130, 246, 0.18);
  border-radius: 4px;
  /* H5：拖拽中把这一行的手势交给 JS，避免页面跟着滚 */
  touch-action: none;
}
/* 拖拽时锁住滚动容器（H5 / App 的页面滚动由 preventDefault + 这个共同兜底） */
.settings-page.settings-dragging {
  overflow: hidden;
}

.section-divider {
  height: 8px;
  background: #f8fafc;
  border-top: 1px solid #f1f5f9;
  border-bottom: 1px solid #f1f5f9;
}

.settings-form {
  padding: 4px 16px 0;
}

.settings-form :deep(.uv-form-item__body) {
  padding: 7px 0;
}

.settings-form :deep(.uv-form-item__body__left) {
  margin-bottom: 2px !important;
}

.settings-form :deep(.uv-form-item__body__left__content__label) {
  font-size: 13px;
  color: #64748b;
}

/* vConsole 开关：关闭/开启固定在同一行，不被表单宽度挤成两行 */
.settings-form :deep(.vconsole-radio) {
  flex: 0 0 auto;
  width: auto;
  flex-wrap: nowrap;
}

.settings-form :deep(.vconsole-radio .uv-radio) {
  flex: 0 0 auto;
  overflow: visible;
}

.settings-form :deep(.vconsole-radio .uv-radio__label-wrap) {
  flex: 0 0 auto;
}

.settings-form :deep(.vconsole-radio .uv-radio__label-wrap text) {
  white-space: nowrap;
}

.merge-columns {
  display: flex;
  align-items: center;
  padding: 10px 0 4px;
  font-size: 12px;
  color: #64748b;
}

.merge-column {
  flex: 1;
  min-width: 0;
}

.merge-column:nth-child(2) {
  margin-left: 10px;
}

.merge-switch-label {
  flex: 0 0 46px;
  width: 46px;
  text-align: center;
}

.merge-action-label {
  flex: 0 0 52px;
  width: 52px;
}

.merge-row {
  display: flex;
  align-items: center;
  padding: 4px 0;
}

.merge-field {
  flex: 1;
  min-width: 0;
}

.merge-field + .merge-field {
  margin-left: 10px;
}

.merge-switch {
  flex: 0 0 46px;
  display: flex;
  justify-content: center;
}

.merge-delete {
  flex: 0 0 auto;
  margin-left: 8px;
}

.action-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-top: 14px;
}

.account-panel {
  padding: 0 16px 18px;
}

.tab-panel {
  padding: 16px 0 0;
  border-top: 1px solid #f1f5f9;
}

.account-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 14px;
  background: #eff6ff;
  border-left: 3px solid #2563eb;
  border-radius: 4px;
}

.account-summary-copy {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  margin-right: 12px;
}

.summary-label {
  font-size: 12px;
  line-height: 18px;
  color: #64748b;
}

.summary-name {
  margin-top: 2px;
  overflow: hidden;
  font-size: 16px;
  font-weight: 600;
  line-height: 24px;
  color: #1e3a8a;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-actions {
  margin-top: 12px;
}

.form-stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.captcha-row {
  display: flex;
  align-items: flex-end;
}

.captcha-row :deep(.uv-input) {
  flex: 1;
  min-width: 0;
}

.captcha-image {
  flex: 0 0 104px;
  width: 104px;
  height: 36px;
  margin: 0 0 1px 12px;
  border: 1px solid #e2e8f0;
  border-radius: 4px;
  cursor: pointer;
  object-fit: cover;
}

.pool-block + .pool-block {
  border-top: 1px solid #e2e8f0;
}

.pool-content {
  padding-top: 2px;
}

.account-table {
  overflow: hidden;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
}

.account-table-row {
  display: flex;
  align-items: center;
  min-height: 42px;
  padding: 0 12px;
  font-size: 13px;
  border-bottom: 1px solid #f1f5f9;
}

.account-table-row:last-child {
  border-bottom: 0;
}

.account-table-head {
  min-height: 34px;
  font-size: 12px;
  color: #64748b;
  background: #f8fafc;
}

.account-click-row {
  color: #334155;
}

.account-current {
  background: #eff6ff;
  box-shadow: inset 3px 0 0 #60a5fa;
}

.account-name {
  overflow: hidden;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-muted {
  color: #64748b;
}

.account-quota {
  color: #334155;
}

.empty-state {
  padding: 14px 12px;
  font-size: 13px;
  color: #94a3b8;
}

.pool-form {
  margin-top: 16px;
}

.cache-actions {
  margin-top: 0;
}

.cache-editor {
  margin-top: 14px;
}

.cache-editor :deep(.uv-textarea) {
  background: #f8fafc;
}

@media (max-width: 480px) {
  .settings-page {
    padding: 20px 16px 32px;
  }

  .section-label,
  .collapse-trigger {
    padding-right: 14px;
    padding-left: 14px;
  }

  .expand-area,
  .settings-form,
  .account-panel {
    padding-right: 14px;
    padding-left: 14px;
  }

  .settings-title {
    font-size: 22px;
    line-height: 30px;
  }

  .merge-action-label {
    flex-basis: 46px;
    width: 46px;
  }

  .account-table-row {
    padding: 0 9px;
  }
}
</style>

<style>
/* hover-class 不会被 scoped 处理，单独放非 scoped 块（类名唯一，不影响其它页面） */
.home-entry-hover {
  transform: scale(0.95);
  box-shadow:
    0 3px 8px -4px rgba(37, 99, 235, 0.45),
    inset 0 1px 0 rgba(255, 255, 255, 0.16) !important;
}
</style>
