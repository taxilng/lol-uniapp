import {
	createSSRApp
} from "vue";
import { createPinia } from 'pinia'
import App from "./App.vue";
// #ifdef H5
import { initInteractionTracker } from "@/utils/wuwanInteraction";
initInteractionTracker();
// #endif
const pinia = createPinia()
export function createApp() {
	const app = createSSRApp(App);
	app.use(pinia)
	return {
		app,
	};
}
