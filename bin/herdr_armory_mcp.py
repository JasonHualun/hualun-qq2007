#!/usr/bin/env python3
"""Read configured MCP servers, never command caches. No server processes are started."""
import copy
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from contextlib import contextmanager

try:
    import tomllib
except ImportError:
    try:
        import tomli as tomllib
    except ImportError:
        tomllib = None


class ConfigError(ValueError):
    pass


def unique(pairs):
    d = dict(pairs)
    if len(d) != len(pairs):
        raise ConfigError("配置含重复键，未修改。")
    return d


def dump(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False)


def encode_toml(v):
    if isinstance(v, dict):
        return "{ " + ", ".join(dump(k) + " = " + encode_toml(x) for k, x in v.items()) + " }"
    if isinstance(v, list):
        return "[" + ", ".join(encode_toml(x) for x in v) + "]"
    if not isinstance(v, (str, bool, int, float)):
        raise ConfigError("此配置无法无损转换到 TOML。")
    return dump(v)


def parse_toml(text):
    if tomllib:
        return tomllib.loads(text)
    for py in (shutil.which("python3.11"), "/opt/homebrew/bin/python3", "/usr/local/bin/python3"):
        if py and os.path.isfile(py):
            r = subprocess.run([py, "-IB", "-c",
                "import sys,json,tomllib;print(json.dumps(tomllib.loads(sys.stdin.read()),default=str))"],
                input=text, text=True, capture_output=True, timeout=5)
            if not r.returncode:
                return json.loads(r.stdout)
    raise ConfigError("不能解析 Codex TOML，请使用 Python 3.11 或更新版本。")


def toml_replace(text, name, value):
    # Identify exact parent and child tables with a real TOML parser. Never glob by prefix.
    headers = list(re.finditer(r"(?m)^[ \t]*\[.+\][ \t]*(?:#.*)?\r?$", text))
    for i in reversed(range(len(headers))):
        match = headers[i]
        try:
            section = parse_toml(match.group()).get("mcp_servers", {})
        except Exception:
            continue
        if name in section:
            end = headers[i+1].start() if i+1 < len(headers) else len(text)
            text = text[:match.start()] + text[end:]
    if value is not None:
        lines = [f"[mcp_servers.{dump(name)}]"]
        lines.extend(dump(k) + " = " + encode_toml(v) for k,v in value.items())
        text = text.rstrip() + "\n\n" + "\n".join(lines) + "\n"
    return text


# Only load the top-level MCP mapping. Preserve unrelated YAML comments and styles.
YAML_READ = """
import json,sys,yaml
from yaml.constructor import ConstructorError
class Load(yaml.SafeLoader):
    def construct_mapping(self, node, deep=False):
        data=super().construct_mapping(node,deep=deep)
        if len(data)!=len(node.value):
            raise ValueError("duplicate key")
        return data
raw=sys.stdin.read()
v=yaml.load(raw,Loader=Load) or {}
print(json.dumps(v,ensure_ascii=False,allow_nan=False))
"""


def yaml_read(text):
    for exe in (sys.executable, str(Path.home()/".hermes/hermes-agent/venv/bin/python3"), shutil.which("python3")):
        if not exe or not os.path.isfile(exe):
            continue
        result = subprocess.run([exe, "-IB", "-c", YAML_READ], text=True,
                                capture_output=True, input=text, timeout=5)
        if result.returncode == 0:
            return json.loads(result.stdout, object_pairs_hook=unique)
    raise ConfigError("Hermes 配置无法安全解析，请检查 YAML 和已有的 PyYAML 环境。")


def yaml_span(text):
    m = re.search(r"(?m)^mcp_servers[ \t]*:", text)
    if not m:
        return len(text), len(text)
    end = re.search(r"(?m)^[^\s#]", text[m.end():])
    return m.start(), m.end() + end.start() if end else len(text)


DSH = "@deepseek-ai/dsh-mcp-client"
DSH_MARK = "# herdr-armory-mcp "
DSH_RE = re.compile(r"(?m)^# herdr-armory-mcp ([\w-]+)\r?\n- ([^\n]+)\n?")


def dsh_entries(text):
    entries = {}
    for m in DSH_RE.finditer(text):
        entry = json.loads(m[2], object_pairs_hook=unique)["insert"][0]
        cfg = dict(entry["config"])
        if entry.get("name") != DSH or cfg.pop("serverName") != m[1] or m[1] in entries:
            raise ConfigError("dsh MCP 标记冲突。")
        cfg["disabled"] = entry.get("disabled", False)
        entries[m[1]] = cfg
    if DSH in DSH_RE.sub("",text):
        raise ConfigError("dsh 已有手写的 MCP 插件，请在原配置中管理。")
    return entries


def dsh_replace(text, name, value):
    text = DSH_RE.sub(lambda m: "" if m[1] == name else m[0], text)
    if value is not None:
        if not re.fullmatch("[A-Za-z0-9_-]{1,32}", name):
            raise ConfigError("dsh 只接受 1–32 位字母、数字、下划线或短横线。")
        if re.sub(r"(?m)^\s*#.*$", "", text).strip() == "[]":
            text = re.sub(r"(?m)^[ \t]*\[\][ \t]*$", "", text)
        cfg = dict(value)
        off = cfg.pop("disabled",False)
        entry = {"id":"herdr-mcp-"+name,"name":DSH,"disabled":off,"config":{"serverName":name,**cfg}}
        text = text.rstrip() + "\n" + DSH_MARK + name + "\n- " + dump({"insert":[entry]}) + "\n"
    if not re.sub(r"(?m)^\s*#.*$", "", text).strip():
        text += "\n[]\n"
    return text


def sources(home, wb):
    yield "Claude", "json", home/".claude.json"
    yield "Claude", "json", home/".claude/settings.json"
    # Claude has no uniform global enabled flag. Detached definitions live outside discovery.
    yield "Claude", "park", home/".claude/herdr-detached-mcp.json"
    yield "Gemini", "json", home/".gemini/config/mcp_config.json"
    yield "Codex", "toml", home/".codex/config.toml"
    yield "Hermes", "yaml", home/".hermes/config.yaml"
    if wb:
        yield "WorkBuddy", "wb", home/".workbuddy/mcp.json"
    if (home/".dsh/profiles/headless/cordis.patch.yml").exists():
        yield "dsh", "dsh", home/".dsh/profiles/headless/cordis.patch.yml"


def decode(kind, text, home):
    if kind == "toml":
        doc = parse_toml(text)
        entries = doc.get("mcp_servers", {})
    elif kind == "yaml":
        start,end = yaml_span(text)
        doc = yaml_read(text[start:end]) if end > start else {}
        if not isinstance(doc, dict) or set(doc)-{"mcp_servers"}:
            raise ConfigError("Hermes 配置段不完整。")
        entries = doc.get("mcp_servers") or {}
    elif kind == "dsh":
        doc = entries = dsh_entries(text)
    else:
        doc = json.loads(text or "{}",object_pairs_hook=unique)
        entries = doc if kind=="wb" and doc and "mcpServers" not in doc else doc.get("mcpServers",{})
    if not isinstance(entries,dict) or not all(isinstance(k,str) and k.strip() and isinstance(v,dict) for k,v in entries.items()):
        raise ConfigError("MCP 配置格式异常。")
    return doc, entries


class File:
    def __init__(self, home, agent, kind, path):
        self.home, self.agent, self.kind, self.path = home,agent,kind,path
        self.raw = path.read_bytes() if path.exists() else None
        self.text = (self.raw or b"").decode("utf-8")
        self.doc,self.entries = decode(kind,self.text,home)
        self.updated = self.raw

    def edit(self, name, value):
        if self.path.is_symlink() or (self.path.is_file() and self.path.stat().st_nlink > 1):
            raise ConfigError(f"{self.agent} 的配置是链接，请从原件管理。")
        entries = dict(self.entries)
        if value is None:
            entries.pop(name,None)
        else:
            entries[name]=value
        doc=copy.deepcopy(self.doc)
        if self.kind=="toml":
            out=toml_replace(self.text,name,value)
            doc["mcp_servers"]=entries
        elif self.kind=="yaml":
            start,end=yaml_span(self.text)
            body="mcp_servers:\n"+"".join("  "+dump(k)+": "+dump(v)+"\n" for k,v in entries.items())
            out=self.text[:start]+("\n" if start and self.text[start-1]!="\n" else "")+(body if entries else "mcp_servers: {}\n")+self.text[end:]
            doc["mcp_servers"]=entries
        elif self.kind=="dsh":
            out=dsh_replace(self.text,name,value)
            doc=entries
        else:
            if self.doc is self.entries:
                doc=entries
            else:
                doc["mcpServers"]=entries
            out=json.dumps(doc,ensure_ascii=False,indent=2)+"\n"
        check,readback=decode(self.kind,out,self.home)
        if self.kind=="toml" and not entries and "mcp_servers" not in check:
            doc.pop("mcp_servers",None)
        if readback!=entries or check!=doc:
            raise ConfigError(f"{self.agent} 不能无损修改，原配置未写入。")
        self.updated=out.encode()


def enabled(f,cfg):
    return f.kind!="park" and str(cfg.get("enabled",True)).lower() not in {"false","0","off","no"} and cfg.get("disabled",False) is not True


def translated(cfg,agent):
    """Translate common transports only. Don't silently drop restrictions or auth settings."""
    src=dict(cfg)
    for k in ("enabled","disabled"):
        src.pop(k,None)
    kind=src.pop("type",None) or src.pop("transport",None)
    url=src.pop("serverUrl",None) or src.pop("url",None)
    if url and kind not in ("http","streamable-http","streamable_http",None):
        raise ConfigError("该连接类型不能在目标端直接复用。")
    if url and not kind and "url" in cfg and agent=="Gemini" and "http_headers" not in cfg:
        raise ConfigError("无法确认该服务器使用 HTTP 还是 SSE，未接入。")
    if url:
        dest={"serverUrl" if agent=="Gemini" else "url":url}
        headers=src.pop("http_headers",None) or src.pop("headers",None)
        if headers:
            dest["http_headers" if agent=="Codex" else "headers"]=headers
        if agent in ("Claude","WorkBuddy"):
            dest["type"]="http"
        if agent=="dsh":
            dest["transport"]="streamable-http"
    elif src.get("command") and kind in (None,"stdio"):
        dest={k:src.pop(k) for k in ("command","args","env") if k in src}
        if agent=="Claude":
            dest["type"]="stdio"
        if agent in ("Codex","Hermes","dsh") and "cwd" in src:
            dest["cwd"]=src.pop("cwd")
        if agent=="dsh":
            dest["transport"]="stdio"
            dest.setdefault("args",[])
            dest.setdefault("env",{})
    else:
        raise ConfigError("没有可复用的启动命令或网址。")
    if src:
        raise ConfigError("来源有目标端不兼容的专属参数，请先在目标端配置。")
    return dest


def contains_secret(cfg):
    if isinstance(cfg.get("server"),dict):
        cfg=cfg["server"]
    # Existing entries can be switched in place. Never duplicate literal credentials across agents.
    for section in ("env","headers","http_headers"):
        fields=cfg.get(section) or {}
        if not isinstance(fields,dict):
            return True
        for key,value in fields.items():
            if (re.search(r"(?i)token|key|password|secret|authorization|cookie|credential",key)
                    and value and not str(value).startswith(("$","%"))):
                return True
    return bool(re.search(r"(?i)(://[^/\s]+:[^/\s]+@|[?&](token|key|secret|api_key)=|--(token|api-key|password)\b|Bearer )",
                          dump([cfg.get(k) for k in ("url","serverUrl","args")])))


def replace(path,data):
    if data is None:
        path.unlink()
        return
    path.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    fd,tmp=tempfile.mkstemp(dir=path.parent,prefix=".armory-")
    try:
        with os.fdopen(fd,"wb") as fp:
            fp.write(data)
            fp.flush()
            os.fsync(fp.fileno())
        os.replace(tmp,path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def same(path,content):
    return not path.is_symlink() and (path.read_bytes() if path.exists() else None)==content


def commit(files):
    changed=[f for f in files if f.raw!=f.updated]
    done=[]
    try:
        for f in changed:
            if not same(f.path,f.raw):
                raise ConfigError("配置已变化，请刷新后重试。")
            replace(f.path,f.updated)
            done.append(f)
        if not all(same(f.path,f.updated) for f in changed):
            raise ConfigError("写入后配置发生变化。")
    except Exception:
        incomplete=False
        for f in reversed(done):
            try:
                if same(f.path,f.updated):
                    replace(f.path,f.raw)
                else:
                    incomplete=True
            except Exception:
                incomplete=True
        msg="部分配置有并发改动或恢复失败，请刷新核对。" if incomplete else "写入失败，未完成的变更已回退。请刷新后重试。"
        raise ConfigError(msg) from None


@contextmanager
def locked(home):
    lock=home/".config/herdr-app/data/hualun-armory/config.lock"
    lock.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    with lock.open("a+b") as fp:
        if os.name=="nt":
            import msvcrt
            msvcrt.locking(fp.fileno(),msvcrt.LK_NBLCK,1)
        else:
            import fcntl
            fcntl.flock(fp,fcntl.LOCK_EX|fcntl.LOCK_NB)
        yield


def clean_gemini_cache(home,name):
    # Only exact, direct cache folders. Never follow a link or remove an extension directory.
    if not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]*",name):
        return False
    done=True
    for variant in ("antigravity-cli","antigravity"):
        root=home/".gemini"/variant/"mcp"
        p=root/name
        if not p.is_dir():
            continue
        if p.resolve()!=p.absolute() or not Path("/usr/bin/trash").exists():
            done=False
            continue
        try:
            if not all(x.is_file() and x.suffix in {".json",".md"} for x in p.iterdir()):
                done=False
                continue
            result=subprocess.run(["/usr/bin/trash",str(p)],capture_output=True,timeout=3)
            done=done and result.returncode==0
        except (OSError,subprocess.SubprocessError):
            done=False
    return done


class Registry:
    def __init__(self,home,wb):
        self.home=home
        self.wb=wb
        self.files=[]
        self.errors=[]
        for agent,kind,path in sources(home,wb):
            try:
                self.files.append(File(home,agent,kind,path))
            except Exception as e:
                self.errors.append(str(e) if isinstance(e,ConfigError) else f"{agent} 配置解析失败，请先检查。")
        self.agents=list(dict.fromkeys(f.agent for f in self.files if f.path.parent.is_dir()
                         or f.agent=="Gemini" and (home/".gemini").is_dir()))
        self.names=sorted({n for f in self.files for n in f.entries},key=str.casefold)

    def refs(self,name):
        return [(f,f.entries[name]) for f in self.files if name in f.entries]

    def describe(self,name):
        refs=self.refs(name)
        owners=list(dict.fromkeys(f.agent for f,c in refs))
        active=list(dict.fromkeys(f.agent for f,c in refs if enabled(f,c)))
        rev=dump([self.agents,[(f.agent,f.kind,c) for f,c in refs]])
        return dict(name=name,agents=active,configuredAgents=owners,
                    editableAgents=self.agents,revision=hashlib.sha256(rev.encode()).hexdigest(),
                    privateAgents=list(dict.fromkeys(f.agent for f,c in refs if contains_secret(c))))

    def toggle(self,name,agent,on,source):
        targets=[f for f in self.files if f.agent==agent]
        refs=self.refs(name)
        own=[(f,c) for f,c in refs if f.agent==agent]
        if agent not in self.agents or not targets:
            raise ConfigError("本机未找到这个 Agent 的配置目录。")
        if any(enabled(f,c) for f,c in own)==on:
            raise ConfigError("关联状态已改变，请刷新。")
        if agent=="Claude" and own:
            if len(own)>1:
                raise ConfigError("Claude 两处存在同名配置，请先核对来源。")
            f,c=own[0]
            if not on:
                # Relocate the original definition so Claude no longer discovers it.
                parked=next(t for t in targets if t.kind=="park")
                parked.edit(name,{"source":f.path.name,"server":c})
                f.edit(name,None)
                return
            if f.kind=="park":
                target=next(t for t in targets if t.kind!="park" and t.path.name==c["source"])
                value=dict(c["server"])
                value.pop("disabled",None)
                value.pop("enabled",None)
                target.edit(name,value)
                f.edit(name,None)
                return
        if not own:
            choices=[(f,c) for f,c in refs if f.agent==source]
            if len(choices)!=1:
                raise ConfigError("请确认唯一的来源 Agent。")
            f,c=choices[0]
            if f.kind=="park":
                c=c["server"]
            if contains_secret(c):
                raise ConfigError("来源含私密凭据，不能跨 Agent 复制。请在目标端单独配置。")
            c=dict(c)
            if f.agent=="Codex" and c.get("url"):
                c.setdefault("type","http")
            value=translated(c,agent)
            own=[(targets[0],value)]
        for f,cfg in own:
            cfg=dict(cfg)
            cfg.pop("enabled",None)
            cfg.pop("disabled",None)
            if f.kind in ("toml","yaml"):
                cfg["enabled"]=on
            elif agent!="Claude":
                cfg["disabled"]=not on
            f.edit(name,cfg)

    def apply(self,name,revision,agent=None,on=None,source=None):
        if self.errors:
            raise ConfigError("有配置未能解析，未执行。"+" ".join(self.errors))
        if name not in self.names or self.describe(name)["revision"]!=revision:
            raise ConfigError("配置已变化，请刷新后重新确认。")
        if not agent:
            if not self.wb:
                raise ConfigError("整项删除需要在完整武器库确认所有 Agent。")
            for f,c in self.refs(name):
                f.edit(name,None)
        else:
            self.toggle(name,agent,on,source)
        commit(self.files)
        if not agent and any(f.agent=="Gemini" for f,_ in self.refs(name)) and not clean_gemini_cache(self.home,name):
            return "已删除配置。部分缓存未清理，不会计作已接入。"
        return "已从全部已列出的 Agent 删除该 MCP。" if not agent else (
            f"已为 {agent} 关联该 MCP。" if on else f"已解除 {agent} 的关联，可重新接入。")

