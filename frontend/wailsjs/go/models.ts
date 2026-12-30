export namespace backend {
	
	export class Health {
	    status: string;
	    translator_ready: boolean;
	    translator_status: string;
	    active_model?: string;
	    active_model_path?: string;
	    ocr_loaded: boolean;
	    device_info?: Record<string, any>;
	
	    static createFrom(source: any = {}) {
	        return new Health(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.status = source["status"];
	        this.translator_ready = source["translator_ready"];
	        this.translator_status = source["translator_status"];
	        this.active_model = source["active_model"];
	        this.active_model_path = source["active_model_path"];
	        this.ocr_loaded = source["ocr_loaded"];
	        this.device_info = source["device_info"];
	    }
	}

}

export namespace config {
	
	export class GlossaryEntry {
	    source: string;
	    target: string;
	
	    static createFrom(source: any = {}) {
	        return new GlossaryEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.source = source["source"];
	        this.target = source["target"];
	    }
	}
	export class Config {
	    hotkey: string;
	    hotkey_display: string;
	    ocr_enabled: boolean;
	    ocr_hotkey: string;
	    ocr_hotkey_display: string;
	    watch_hotkey: string;
	    watch_hotkey_display: string;
	    watch_interval_ms: number;
	    logging_enabled: boolean;
	    server_port: number;
	    theme: string;
	    acceleration_device: string;
	    cpu_threads: number;
	    ui_idle_minutes: number;
	    ai_idle_minutes: number;
	    launch_at_login: boolean;
	    target_lang: string;
	    translation_style: string;
	    glossary?: GlossaryEntry[];
	    history_enabled: boolean;
	    smart_line_merge: boolean;
	    model_download_source: string;
	    model_download_base_url: string;
	    active_model_path?: string;
	
	    static createFrom(source: any = {}) {
	        return new Config(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.hotkey = source["hotkey"];
	        this.hotkey_display = source["hotkey_display"];
	        this.ocr_enabled = source["ocr_enabled"];
	        this.ocr_hotkey = source["ocr_hotkey"];
	        this.ocr_hotkey_display = source["ocr_hotkey_display"];
	        this.watch_hotkey = source["watch_hotkey"];
	        this.watch_hotkey_display = source["watch_hotkey_display"];
	        this.watch_interval_ms = source["watch_interval_ms"];
	        this.logging_enabled = source["logging_enabled"];
	        this.server_port = source["server_port"];
	        this.theme = source["theme"];
	        this.acceleration_device = source["acceleration_device"];
	        this.cpu_threads = source["cpu_threads"];
	        this.ui_idle_minutes = source["ui_idle_minutes"];
	        this.ai_idle_minutes = source["ai_idle_minutes"];
	        this.launch_at_login = source["launch_at_login"];
	        this.target_lang = source["target_lang"];
	        this.translation_style = source["translation_style"];
	        this.glossary = this.convertValues(source["glossary"], GlossaryEntry);
	        this.history_enabled = source["history_enabled"];
	        this.smart_line_merge = source["smart_line_merge"];
	        this.model_download_source = source["model_download_source"];
	        this.model_download_base_url = source["model_download_base_url"];
	        this.active_model_path = source["active_model_path"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace history {
	
	export class Entry {
	    id: string;
	    source: string;
	    result: string;
	    target_lang?: string;
	    style?: string;
	    origin?: string;
	    starred: boolean;
	    created_at: number;
	
	    static createFrom(source: any = {}) {
	        return new Entry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.source = source["source"];
	        this.result = source["result"];
	        this.target_lang = source["target_lang"];
	        this.style = source["style"];
	        this.origin = source["origin"];
	        this.starred = source["starred"];
	        this.created_at = source["created_at"];
	    }
	}

}

export namespace uidaemon {
	
	export class WatchRect {
	    left: number;
	    top: number;
	    right: number;
	    bottom: number;
	
	    static createFrom(source: any = {}) {
	        return new WatchRect(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.left = source["left"];
	        this.top = source["top"];
	        this.right = source["right"];
	        this.bottom = source["bottom"];
	    }
	}
	export class ResultPayload {
	    source: string;
	    result: string;
	    error: string;
	    loading: boolean;
	    streaming?: boolean;
	    target_lang?: string;
	    elapsed_ms?: number;
	    watching?: boolean;
	    watch_paused?: boolean;
	    watch_rect?: WatchRect;
	
	    static createFrom(source: any = {}) {
	        return new ResultPayload(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.source = source["source"];
	        this.result = source["result"];
	        this.error = source["error"];
	        this.loading = source["loading"];
	        this.streaming = source["streaming"];
	        this.target_lang = source["target_lang"];
	        this.elapsed_ms = source["elapsed_ms"];
	        this.watching = source["watching"];
	        this.watch_paused = source["watch_paused"];
	        this.watch_rect = this.convertValues(source["watch_rect"], WatchRect);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class Status {
	    ready: boolean;
	    mode: string;
	    visible: boolean;
	    settings_open: boolean;
	    hotkeys_paused: boolean;
	
	    static createFrom(source: any = {}) {
	        return new Status(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ready = source["ready"];
	        this.mode = source["mode"];
	        this.visible = source["visible"];
	        this.settings_open = source["settings_open"];
	        this.hotkeys_paused = source["hotkeys_paused"];
	    }
	}

}

export namespace wailsui {
	
	export class APITestResult {
	    ok: boolean;
	    latency_ms: number;
	    active_model: string;
	    models: string[];
	    device: string;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new APITestResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ok = source["ok"];
	        this.latency_ms = source["latency_ms"];
	        this.active_model = source["active_model"];
	        this.models = source["models"];
	        this.device = source["device"];
	        this.error = source["error"];
	    }
	}
	export class LocalModelInfo {
	    id: string;
	    rel_path: string;
	    filename: string;
	    size_bytes: number;
	    is_default: boolean;
	
	    static createFrom(source: any = {}) {
	        return new LocalModelInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.rel_path = source["rel_path"];
	        this.filename = source["filename"];
	        this.size_bytes = source["size_bytes"];
	        this.is_default = source["is_default"];
	    }
	}
	export class OCRResult {
	    text: string;
	    elapsed_ms: number;
	
	    static createFrom(source: any = {}) {
	        return new OCRResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.text = source["text"];
	        this.elapsed_ms = source["elapsed_ms"];
	    }
	}
	export class ResultView {
	    source: string;
	    result: string;
	    error: string;
	    loading: boolean;
	    streaming?: boolean;
	    target_lang?: string;
	    elapsed_ms?: number;
	    watching?: boolean;
	    watch_paused?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ResultView(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.source = source["source"];
	        this.result = source["result"];
	        this.error = source["error"];
	        this.loading = source["loading"];
	        this.streaming = source["streaming"];
	        this.target_lang = source["target_lang"];
	        this.elapsed_ms = source["elapsed_ms"];
	        this.watching = source["watching"];
	        this.watch_paused = source["watch_paused"];
	    }
	}
	export class TranslateResult {
	    source: string;
	    result: string;
	    elapsed_ms: number;
	
	    static createFrom(source: any = {}) {
	        return new TranslateResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.source = source["source"];
	        this.result = source["result"];
	        this.elapsed_ms = source["elapsed_ms"];
	    }
	}
	export class UIState {
	    config: config.Config;
	    health: backend.Health;
	    mode: string;
	    result: ResultView;
	    startup_loading: boolean;
	    startup_status: string;
	    startup_error: string;
	    settings_open: boolean;
	    visible: boolean;
	    pinned?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new UIState(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.config = this.convertValues(source["config"], config.Config);
	        this.health = this.convertValues(source["health"], backend.Health);
	        this.mode = source["mode"];
	        this.result = this.convertValues(source["result"], ResultView);
	        this.startup_loading = source["startup_loading"];
	        this.startup_status = source["startup_status"];
	        this.startup_error = source["startup_error"];
	        this.settings_open = source["settings_open"];
	        this.visible = source["visible"];
	        this.pinned = source["pinned"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

