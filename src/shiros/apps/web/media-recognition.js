/* Local previews stay in this dialog. Only the confirmed text goes back to the composer. */
(() => {
  'use strict';
  const I=window.ShirosI18n,t=I.message;
  I.register({
    '识别附件':'Recognize attachment','选择文件':'Choose file','更换文件':'Replace file','移除附件':'Remove file',
    '拖入图片、音频或文档，也可以直接粘贴截图。':'Drop an image, audio file or document, or paste a screenshot.',
    '单个文件最大 {0} MB':'One file up to {0} MB','只支持一次识别一个文件。':'Choose one file at a time.',
    '开始录音':'Record audio','停止录音':'Stop recording','正在请求麦克风权限…':'Requesting microphone access…',
    '无法录音，请检查麦克风权限或选择音频文件。':'Check microphone access or choose an audio file.',
    '录音中 · {0} / {1}':'Recording · {0} / {1}','录音为空，请重新录制。':'Recording is empty. Try again.',
    '文件为空，请重新选择。':'This file is empty. Choose another file.',
    '不支持这种文件格式，请重新选择。':'Unsupported file type. Choose another file.',
    '文件过大，请选择不超过 {0} MB 的文件。':'Choose a file up to {0} MB.',
    '本机转写每段最长 {0}，请将音频分段。':'Split the audio into clips no longer than {0} for local transcription.',
    '浏览器无法解码这段音频，请换用 WAV 文件。':'This audio could not be decoded. Try a WAV file.',
    '识别内容':'Task','文字识别':'OCR','图片描述':'Image description','语音转写':'Transcription',
    '文档提取':'Extract document text','处理方式':'Run with','本机':'Local','外接 API':'External API',
    '仅在本机提取文档文字。':'Document text is extracted locally.',
    '本机暂时无法识别，请检查本机引擎或切换到外接 API。':'Local recognition is unavailable. Check the local engine or switch to an external API.',
    '请在「API 与模型」中分配对应角色，并允许发送附件。':'Assign the role and allow attachments in APIs & models.',
    '允许本次将此附件发送给 {0}，可能产生费用。':'Allow this attachment to be sent to {0} this time. Charges may apply.',
    'API 与模型':'APIs & models','重新读取':'Retry','取消':'Cancel','关闭':'Close',
    '正在读取识别设置…':'Loading recognition settings…','无法读取识别设置。':'Could not load recognition settings.',
    '识别设置已更新，请重新核对。':'Recognition settings changed. Review the updated settings.',
    '开始识别':'Recognize','发送并识别':'Send and recognize','重新识别':'Recognize again',
    '正在识别…':'Recognizing…','识别失败，请检查文件和模型设置。':'Recognition failed. Check the file and model settings.',
    '没有识别到文字。':'No text found.','核对并编辑文字':'Review and edit text','插入文字':'Insert text',
  });
  const formats={
    ocr:['png','jpg','jpeg','webp'],
    transcription:['mp3','wav','m4a','webm','ogg','flac'],
    document:['txt','md','markdown','pdf','docx','csv'],
  };
  const accept=Object.values(formats).flat().map(ext=>'.'+ext).join(',');
  const maxSeconds=limit=>Math.floor((limit-44)/32000);
  const clock=s=>[Math.floor(s/60),s%60].map(n=>String(n).padStart(2,'0')).join(':');
  const release=stream=>stream?.getTracks().forEach(track=>track.stop());
  function asDataURL(file){
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=()=>reject(reader.error);
      reader.readAsDataURL(file);
    });
  }
  // The Windows speech engine accepts PCM WAV. Resample offline, without playing the clip.
  async function speechWav(file,limit,duration){
    const tooLong=()=>t('本机转写每段最长 {0}，请将音频分段。',clock(maxSeconds(limit)));
    if(Number.isFinite(duration)&&duration*32000+44>limit)throw tooLong();
    let audio;
    try{
      const context=new OfflineAudioContext(1,1,16000);
      audio=await context.decodeAudioData(await file.arrayBuffer());
    }catch{throw t('浏览器无法解码这段音频，请换用 WAV 文件。');}
    const bytes=audio.length*2;
    if(bytes+44>limit)throw tooLong();
    const wav=new DataView(new ArrayBuffer(bytes+44));
    const tag=(at,text)=>[...text].forEach((ch,i)=>wav.setUint8(at+i,ch.charCodeAt(0)));
    const u32=(at,value)=>wav.setUint32(at,value,true);
    const u16=(at,value)=>wav.setUint16(at,value,true);
    tag(0,'RIFF');u32(4,bytes+36);tag(8,'WAVEfmt ');u32(16,16);
    u16(20,1);u16(22,1);u32(24,16000);u32(28,32000);u16(32,2);u16(34,16);
    tag(36,'data');u32(40,bytes);
    const channels=Array.from({length:audio.numberOfChannels},(_,n)=>audio.getChannelData(n));
    for(let i=0;i<audio.length;i++){
      let value=0;
      for(const channel of channels)value+=channel[i];
      wav.setInt16(44+i*2,Math.min(32767,Math.max(-32768,Math.round(value*32768/channels.length))),true);
    }
    return new File([wav],file.name.replace(/\.[^.]+$/,'.wav'),{type:'audio/wav'});
  }
  async function request(action,data,signal){
    const response=await fetch('/ui-api/recognition/'+action,{
      method:'POST',cache:'no-store',signal,
      headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},
      body:JSON.stringify(data),
    });
    const result=await response.json();
    if(!response.ok||result.error)throw Object.assign(new Error(),{detail:result.detail,changed:response.status===409});
    return result;
  }
  function open({file,onText}){
    if(document.querySelector('dialog.media-recognition[open]'))return;
    const dialog=document.createElement('dialog');
    dialog.className='ai-sheet media-recognition';
    I.attribute(dialog,'aria-label',t('识别附件'));
    dialog.innerHTML=`
      <header><h2>识别附件</h2><button class="ai-tool media-close" aria-label="关闭">×</button></header>
      <div class="ai-sheet-main">
        <div class="media-pick">
          <input type="file" hidden>
          <div class="media-intro">拖入图片、音频或文档，也可以直接粘贴截图。</div>
          <div class="media-preview"></div><strong class="media-name"></strong>
          <div class="media-actions"><button class="media-browse" autofocus>选择文件</button>
            <button class="media-record">开始录音</button><button class="media-remove" hidden>移除附件</button></div>
          <small class="media-size"></small>
        </div>
        <div class="media-config" hidden>
          <div class="ai-fields">
            <label>识别内容<select class="media-role">
              <option value="ocr">文字识别</option><option value="vision">图片描述</option>
              <option value="transcription">语音转写</option><option value="document">文档提取</option>
            </select></label>
            <label>处理方式<select class="media-mode"><option value="local">本机</option><option value="api">外接 API</option></select></label>
          </div>
          <div class="media-engine"></div>
          <label class="media-consent" hidden><input type="checkbox"><span></span></label>
        </div>
        <label class="media-result" hidden>核对并编辑文字<textarea rows="5" spellcheck="false"></textarea></label>
        <div class="media-status" role="status"></div>
      </div>
      <footer>
        <button class="media-settings">API 与模型</button><button class="media-retry" hidden>重新读取</button>
        <button class="media-cancel">取消</button><button class="media-redo" hidden>重新识别</button>
        <button class="ai-primary media-run" disabled>开始识别</button><button class="ai-primary media-insert" hidden>插入文字</button>
      </footer>`;
    I.scanStatic(dialog);
    const $=sel=>dialog.querySelector(sel);
    const input=$('[type=file]'),browse=$('.media-browse'),record=$('.media-record'),preview=$('.media-preview');
    const remove=$('.media-remove');
    const role=$('.media-role'),mode=$('.media-mode'),consent=$('[type=checkbox]'),config=$('.media-config');
    const result=$('.media-result'),editor=$('textarea'),run=$('.media-run'),insert=$('.media-insert');
    const settings=$('.media-settings'),retry=$('.media-retry'),redo=$('.media-redo');
    const controller=new AbortController(),{signal}=controller;
    let options,selected,kind,url,busy=false,capturing=false,recorder,timer,limit=12*1024*1024,revision=0;
    function status(message='',error=false){
      I.text($('.media-status'),message);
      $('.media-status').classList.toggle('ai-bad',error);
    }
    function refresh(){
      const review=!result.hidden,locked=busy||capturing,doc=kind==='document',external=mode.value==='api';
      const engine=options?.engines?.[mode.value]?.[role.value];
      const ready=!!options&&(doc||!!options[mode.value]?.[role.value])&&(!external||!!(engine&&options.settings_revision));
      config.hidden=!selected||review||capturing;
      role.disabled=locked||kind!=='ocr';mode.disabled=locked||doc;
      consent.disabled=locked;
      consent.parentElement.hidden=!external||!ready;
      I.text(consent.nextElementSibling,t('允许本次将此附件发送给 {0}，可能产生费用。',engine));
      const unavailable=external?'请在「API 与模型」中分配对应角色，并允许发送附件。':'本机暂时无法识别，请检查本机引擎或切换到外接 API。';
      I.text($('.media-engine'),!options?'':!ready?t(unavailable):doc?t('仅在本机提取文档文字。'):external?'':engine);
      $('.media-intro').hidden=!!selected||capturing;
      $('.media-size').hidden=capturing||!!selected;
      I.text($('.media-size'),t('单个文件最大 {0} MB',limit/1048576));
      I.text(browse,t(selected?'更换文件':'选择文件'));
      browse.disabled=settings.disabled=remove.disabled=locked;
      remove.hidden=!selected;
      $('.media-actions').hidden=review;
      settings.hidden=review||!window.ShirosAPISettings;
      record.disabled=busy||capturing&&!recorder;
      record.hidden=!!selected||!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder;
      I.text(record,t(capturing?'停止录音':'开始录音'));
      record.classList.toggle('recording',capturing);
      run.hidden=review||!selected;
      run.disabled=locked||!selected||!ready||external&&!consent.checked;
      I.text(run,t(external?'发送并识别':'开始识别'));
      insert.hidden=redo.hidden=!review;
      insert.disabled=!editor.value.trim();
      $('.media-cancel').hidden=review;
    }
    function clearPreview(){
      preview.querySelector('audio')?.pause();
      preview.replaceChildren();
      if(url)URL.revokeObjectURL(url);
      url=null;
    }
    function clearSelection(){
      clearPreview();
      file=selected=kind=null;
      role.value='ocr';mode.value='local';consent.checked=false;
      result.hidden=true;editor.value='';
      $('.media-name').textContent='';
      if(options)status();
      refresh();
    }
    function choose(files){
      if(busy||capturing||!files.length)return;
      clearSelection();
      if(files.length>1){status(t('只支持一次识别一个文件。'),true);return;}
      const next=files[0],ext=next.name.match(/\.([^.]+)$/)?.[1].toLowerCase();
      const type=Object.keys(formats).find(key=>formats[key].includes(ext));
      if(!type){status(t('不支持这种文件格式，请重新选择。'),true);return;}
      if(!next.size){status(t('文件为空，请重新选择。'),true);return;}
      if(next.size>limit){status(t('文件过大，请选择不超过 {0} MB 的文件。',limit/1048576),true);return;}
      selected=next;kind=type;
      for(const item of role.options)item.hidden=item.value!==kind&&!(kind==='ocr'&&item.value==='vision');
      role.value=kind;
      $('.media-name').textContent=next.name;
      if(kind!=='document'){
        const media=document.createElement(kind==='ocr'?'img':'audio');
        media.src=url=URL.createObjectURL(next);
        if(kind==='ocr')media.alt=next.name;
        else media.controls=true;
        preview.append(media);
      }
      refresh();
    }
    async function load(changed=false){
      const current=++revision;
      options=null;consent.checked=false;retry.hidden=true;
      status(t('正在读取识别设置…'));refresh();
      try{
        const payload=await request('options',{},signal);
        if(!dialog.open||current!==revision)return;
        options=payload;
        limit=options.max_bytes;
        if(file)choose([file]);
        else if(selected?.size>limit)choose([selected]);
        else status(changed?t('识别设置已更新，请重新核对。'):'');
      }catch{
        if(!dialog.open||current!==revision)return;
        retry.hidden=false;status(t('无法读取识别设置。'),true);
      }
      refresh();
    }
    async function extract(){
      if(run.disabled||run.hidden)return;
      busy=true;refresh();status(t('正在识别…'));
      try{
        const data={mode:mode.value,role:role.value};
        if(data.mode==='api')Object.assign(data,{consent:consent.checked,settings_revision:options.settings_revision});
        const source=kind==='transcription'&&data.mode==='local'?
          await speechWav(selected,limit,preview.querySelector('audio').duration):selected;
        if(!dialog.open)return;
        data.filename=source.name;data.upload=await asDataURL(source);
        if(!dialog.open)return;
        const value=await request('extract',data,signal);
        if(!dialog.open)return;
        if(!value.text?.trim()){status(t('没有识别到文字。'),true);return;}
        editor.value=value.text;result.hidden=false;
        status(I.join([value.engine,...(value.warnings||[])].filter(Boolean)));
        editor.focus();
      }catch(error){
        if(!dialog.open)return;
        if(error.changed)await load(true);
        else status(error.detail||(error instanceof Error?t('识别失败，请检查文件和模型设置。'):error),true);
      }finally{consent.checked=false;busy=false;refresh();}
    }
    async function capture(){
      if(capturing){if(recorder?.state==='recording')recorder.stop();return;}
      capturing=true;refresh();status(t('正在请求麦克风权限…'));
      let stream;
      try{
        stream=await navigator.mediaDevices.getUserMedia({audio:true});
        if(!dialog.open){release(stream);return;}
        const mime=['audio/webm','audio/ogg','audio/mp4'].find(type=>MediaRecorder.isTypeSupported(type));
        if(!mime)throw new Error();
        recorder=new MediaRecorder(stream,{mimeType:mime});
        const chunks=[];
        let failed=false;
        recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
        recorder.onerror=()=>{failed=true;};
        recorder.onstop=()=>{
          clearInterval(timer);release(stream);capturing=false;recorder=null;
          if(!dialog.open)return;
          refresh();
          if(failed||!chunks.length){status(t('录音为空，请重新录制。'),true);return;}
          const ext=mime==='audio/mp4'?'m4a':mime.split('/')[1];
          choose([new File(chunks,'recording.'+ext,{type:mime})]);
        };
        recorder.start(1000);refresh();
        const start=performance.now(),max=maxSeconds(limit)-1;
        function tick(){
          const seconds=Math.floor((performance.now()-start)/1000);
          status(t('录音中 · {0} / {1}',clock(seconds),clock(max)));
          if(seconds>=max&&recorder.state==='recording')recorder.stop();
        }
        timer=setInterval(tick,500);tick();
      }catch{
        release(stream);recorder=null;capturing=false;refresh();
        status(t('无法录音，请检查麦克风权限或选择音频文件。'),true);
      }
    }
    input.accept=accept;
    input.onchange=()=>{choose(input.files);input.value='';};
    browse.onclick=()=>input.click();record.onclick=capture;
    remove.onclick=()=>{clearSelection();browse.focus();};
    dialog.ondragover=e=>e.preventDefault();
    dialog.ondrop=e=>{e.preventDefault();e.stopPropagation();choose(e.dataTransfer.files);};
    dialog.onpaste=e=>{
      if(!e.clipboardData.files.length||!result.hidden)return;
      e.preventDefault();e.stopPropagation();choose(e.clipboardData.files);
    };
    role.onchange=mode.onchange=()=>{consent.checked=false;if(options)status();refresh();};
    consent.onchange=refresh;
    settings.onclick=()=>window.ShirosAPISettings.open();
    document.addEventListener('shiros:models-changed',()=>load(true),{signal});
    retry.onclick=()=>load();run.onclick=extract;
    redo.onclick=()=>{result.hidden=true;status();refresh();(mode.disabled?run:mode).focus();};
    editor.oninput=()=>{insert.disabled=!editor.value.trim();};
    insert.onclick=()=>{dialog.close();onText(editor.value);};
    $('.media-close').onclick=$('.media-cancel').onclick=()=>dialog.close();
    dialog.onclose=()=>{
      controller.abort();clearPreview();clearInterval(timer);
      if(recorder?.state==='recording')recorder.stop();
      release(recorder?.stream);
      dialog.remove();
    };
    document.body.append(dialog);dialog.showModal();load();
  }
  window.ShirosMedia={open,accept};
})();
