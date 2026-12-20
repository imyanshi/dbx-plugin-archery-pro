<!-- Modified by imyanshi for Archery Pro, based on nixing178/dbx-plugin-archery v0.1.0. -->
<script setup lang="ts">
import { shallowRef } from "vue";
import ResultPopover from "./ResultPopover.vue";
import { t } from "../i18n";
import { navItems, type NavItem, type NavKey } from "../lib/nav";
import NavIcon from "./NavIcon.vue";

const props = defineProps<{
  /** 空串表示当前页不属于任何菜单项（如顶栏铃铛进入的待办列表）。 */
  active: NavKey | "";
  activeChild: string;
  collapsed: boolean;
  open: Record<string, boolean>;
  /** 兼容旧状态：是否展示控制台版本（当前 UI 不在侧栏展示）。 */
  version?: string;
}>();

const emit = defineEmits<{
  collapse: [];
  select: [key: NavKey];
  selectChild: [parent: NavKey, child: string];
  toggle: [key: NavKey, open: boolean];
}>();

const flyout = shallowRef<{ item: NavItem; anchor: HTMLElement; x: number; y: number }>();

/** 当前页落在该菜单的二级项上：父项只做「路径」提示，强调交给二级项。 */
function isOnPath(item: NavItem): boolean {
  if (props.active !== item.key || !props.activeChild) return false;
  return !!item.children?.some((child) => child.key === props.activeChild);
}

/** 当前页就是该菜单本身（Dashboard / 相关文档 / 无二级命中的父项）。 */
function isSelected(item: NavItem): boolean {
  return props.active === item.key && !isOnPath(item);
}

function toggle(item: NavItem, event: MouseEvent): void {
  if (!item.children) {
    emit("select", item.key);
    return;
  }
  if (props.collapsed) {
    const anchor = event.currentTarget as HTMLElement;
    const rect = anchor.getBoundingClientRect();
    flyout.value = flyout.value?.item === item ? undefined : { item, anchor, x: rect.right + 8, y: rect.top };
    return;
  }
  emit("toggle", item.key, !props.open[item.key]);
}
</script>

<template>
  <aside class="side-nav" :class="{ 'is-rail': collapsed }">
    <ul class="side-nav-list">
      <li
        v-for="(item, index) in navItems"
        :key="item.key"
        class="nav-group"
        :style="{ '--i': String(index) }"
      >
        <button
          class="nav-item"
          :class="{
            selected: isSelected(item),
            'on-path': isOnPath(item),
          }"
          :aria-label="t(item.label)"
          :title="collapsed ? t(item.label) : undefined"
          :aria-expanded="item.children ? (collapsed ? flyout?.item === item : !!open[item.key]) : undefined"
          :aria-current="isSelected(item) ? 'page' : undefined"
          @click="toggle(item, $event)"
        >
          <span class="nav-chip">
            <NavIcon :name="item.icon" :size="15" class="nav-item-icon" />
          </span>
          <span class="nav-text">{{ t(item.label) }}</span>
          <NavIcon
            v-if="item.children"
            name="chevron"
            :size="11"
            class="nav-caret"
            :class="{ open: open[item.key] }"
          />
        </button>

        <div
          v-if="item.children && !collapsed"
          class="nav-children"
          :class="{ open: open[item.key] }"
          :inert="open[item.key] ? undefined : true"
        >
          <ul class="nav-children-inner">
            <li v-for="child in item.children" :key="child.key">
              <button
                class="nav-child"
                :class="{ active: active === item.key && activeChild === child.key }"
                :aria-current="
                  active === item.key && activeChild === child.key ? 'page' : undefined
                "
                @click="emit('selectChild', item.key, child.key)"
              >
                {{ t(child.label) }}
              </button>
            </li>
          </ul>
        </div>
      </li>
    </ul>
    <button class="nav-item nav-collapse" :aria-label="t(collapsed ? 'layout.expand' : 'layout.collapse')"
      :title="t(collapsed ? 'layout.expand' : 'layout.collapse')" @click="emit('collapse')">
      <span class="nav-chip"><NavIcon name="sidebar" /></span>
      <span class="nav-text">{{ t("layout.collapse") }}</span>
    </button>
    <ResultPopover v-if="flyout" :anchor="flyout.anchor" :x="flyout.x" :y="flyout.y"
      :label="t(flyout.item.label)" menu @close="flyout = undefined">
      <div class="rg-context">
        <div class="rg-context-label">{{ t(flyout.item.label) }}</div>
        <button v-for="child in flyout.item.children" :key="child.key" role="menuitem"
          @click="emit('selectChild', flyout.item.key, child.key); flyout = undefined">
          <NavIcon v-if="active === flyout.item.key && activeChild === child.key" name="check" :size="14" />
          {{ t(child.label) }}
        </button>
      </div>
    </ResultPopover>
  </aside>
</template>
