import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { createClient } from '@supabase/supabase-js';
import { Search, Plus, MapPin, Compass, X, ArrowUpRight, SlidersHorizontal, Leaf, Mountain, Landmark, Waves, Tent, Sparkles, ImagePlus, LocateFixed, Heart, Menu, Info, CheckCircle2, ShieldCheck, LogOut, Pencil, Eye, EyeOff, Trash2, LockKeyhole } from 'lucide-react';
import 'leaflet/dist/leaflet.css';
import './style.css';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = SUPABASE_URL && SUPABASE_KEY ? createClient(SUPABASE_URL, SUPABASE_KEY) : null;

// Логин помощников преобразуется в технический email Supabase.
// Пароль в коде не хранится.
const MODERATOR_LOGIN = 'activemoders';
const MODERATOR_EMAIL = 'activemoders@karta.example';

const categories = [
  {id:'nature',name:'Природа',icon:Leaf,color:'#4d8b67'},
  {id:'architecture',name:'Архитектура',icon:Landmark,color:'#b17c52'},
  {id:'views',name:'Красивые виды',icon:Mountain,color:'#6887a5'},
  {id:'water',name:'Вода',icon:Waves,color:'#5796a7'},
  {id:'leisure',name:'Отдых',icon:Tent,color:'#9b83b9'},
  {id:'other',name:'Другое',icon:Sparkles,color:'#c58b54'}
];

const iconFor = (cat, active=false) => {
  const c=categories.find(x=>x.id===cat)||categories[5];
  return L.divIcon({className:'custom-pin-wrap',html:`<div class="map-pin ${active?'active':''}" style="--pin:${c.color}"><span></span></div>`,iconSize:[34,42],iconAnchor:[17,38],popupAnchor:[0,-36]});
};

function FlyTo({place}) {
  const map=useMap();
  useEffect(()=>{if(place?.lat!=null&&place?.lng!=null) map.flyTo([place.lat,place.lng],Math.max(map.getZoom(),9),{duration:1.1});},[place,map]);
  return null;
}
function ClickToPlace({enabled,onPick}) {
  useMapEvents({click(e){if(enabled) onPick({lat:e.latlng.lat,lng:e.latlng.lng});}});
  return null;
}

// Убираем фирменный префикс Leaflet (в том числе его значок),
// сохраняя обязательную атрибуцию OpenStreetMap.
function RemoveLeafletPrefix() {
  const map = useMap();
  useEffect(() => { map.attributionControl.setPrefix(''); }, [map]);
  return null;
}

function App(){
  const [places,setPlaces]=useState([]);
  const [selected,setSelected]=useState(null);
  const [route,setRoute]=useState(null);
  const [routeBusy,setRouteBusy]=useState(false);
  const [lightbox,setLightbox]=useState(null);
  const [query,setQuery]=useState('');
  const [suggestions,setSuggestions]=useState([]);
  const [category,setCategory]=useState('all');
  const [modal,setModal]=useState(false);
  const [draft,setDraft]=useState(null);
  const [editingPlace,setEditingPlace]=useState(null);
  const [adding,setAdding]=useState(false);
  const [photos,setPhotos]=useState([]);
  const [photoPreviews,setPhotoPreviews]=useState([]);
  const [existingPhotoUrls,setExistingPhotoUrls]=useState([]);
  const [notice,setNotice]=useState('');
  const [loading,setLoading]=useState(false);
  const [mobilePanel,setMobilePanel]=useState(false);
  const [placing,setPlacing]=useState(false);
  const [choosingLocation,setChoosingLocation]=useState(false);
  const [townSuggestions,setTownSuggestions]=useState([]);
  const [townSearchLoading,setTownSearchLoading]=useState(false);
  const [likeCounts,setLikeCounts]=useState({});
  const [likedPlaceIds,setLikedPlaceIds]=useState([]);
  const [likeBusy,setLikeBusy]=useState(false);
  const [visitorId]=useState(()=>{
    try{let id=localStorage.getItem('karta-visitor-id');if(!id){id=crypto.randomUUID();localStorage.setItem('karta-visitor-id',id);}return id;}catch{return crypto.randomUUID();}
  });

  const [session,setSession]=useState(null);
  const [role,setRole]=useState(null);
  const [loginOpen,setLoginOpen]=useState(false);
  const [loginName,setLoginName]=useState('');
  const [loginPassword,setLoginPassword]=useState('');
  const [loginBusy,setLoginBusy]=useState(false);
  const [showHidden,setShowHidden]=useState(false);

  const isModerator=role==='moderator'||role==='owner';
  const isOwner=role==='owner';

  useEffect(()=>{
    if(!supabase) return;
    supabase.auth.getSession().then(({data})=>setSession(data.session||null));
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,nextSession)=>setSession(nextSession));
    return ()=>subscription.unsubscribe();
  },[]);

  useEffect(()=>{
    let active=true;
    if(!session?.user){
      setRole(null);
      return ()=>{active=false;};
    }
    (async()=>{
      const [ownerResult,moderatorResult]=await Promise.all([
        supabase.rpc('is_map_owner'),
        supabase.rpc('is_map_moderator')
      ]);
      if(!active)return;
      if(!ownerResult.error&&ownerResult.data===true)setRole('owner');
      else if(!moderatorResult.error&&moderatorResult.data===true)setRole('moderator');
      else setRole(null);
    })();
    return ()=>{active=false;};
  },[session]);

  useEffect(()=>{
    if(!supabase)return;
    let alive=true;
    const load=async()=>{
      setLoading(true);
      const {data,error}=await supabase.from('places').select('*').order('created_at',{ascending:false}).limit(1000);
      if(alive&&!error&&data)setPlaces(data);
      if(alive&&error)console.error('Не удалось загрузить места:',error);
      if(alive)setLoading(false);
    };
    load();
    const channel=supabase.channel('places-live')
      .on('postgres_changes',{event:'*',schema:'public',table:'places'},()=>load())
      .subscribe();
    return()=>{alive=false;supabase.removeChannel(channel);};
  },[session]);

  useEffect(()=>{
    if(!supabase)return;
    let alive=true;
    const loadLikes=async()=>{
      const {data,error}=await supabase.from('place_likes').select('place_id,visitor_id');
      if(!alive||error){if(error)console.error('Не удалось загрузить лайки:',error);return;}
      const counts={};const mine=[];
      for(const row of data||[]){counts[row.place_id]=(counts[row.place_id]||0)+1;if(row.visitor_id===visitorId)mine.push(row.place_id);}
      setLikeCounts(counts);setLikedPlaceIds(mine);
    };
    loadLikes();
    const channel=supabase.channel('place-likes-live')
      .on('postgres_changes',{event:'*',schema:'public',table:'place_likes'},()=>loadLikes())
      .subscribe();
    return()=>{alive=false;supabase.removeChannel(channel);};
  },[visitorId]);

  const toggleLike=async(place)=>{
    if(!supabase||!place||likeBusy)return;
    setLikeBusy(true);
    const alreadyLiked=likedPlaceIds.includes(place.id);
    try{
      if(alreadyLiked){
        const {error}=await supabase.from('place_likes').delete().eq('place_id',place.id).eq('visitor_id',visitorId);
        if(error)throw error;
        setLikedPlaceIds(ids=>ids.filter(id=>id!==place.id));
        setLikeCounts(counts=>({...counts,[place.id]:Math.max(0,(counts[place.id]||0)-1)}));
      }else{
        const {error}=await supabase.from('place_likes').insert({place_id:place.id,visitor_id:visitorId});
        if(error&&error.code!=='23505')throw error;
        if(!error){setLikedPlaceIds(ids=>[...ids,place.id]);setLikeCounts(counts=>({...counts,[place.id]:(counts[place.id]||0)+1}));}
      }
    }catch(error){console.error(error);setNotice('Не удалось поставить лайк. Попробуй ещё раз.');}
    finally{setLikeBusy(false);}
  };

  useEffect(()=>{
    if(!query.trim()){setSuggestions([]);return;}
    const timer=setTimeout(async()=>{
      try{
        const r=await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=ru&limit=6&q=${encodeURIComponent(query)}`,{headers:{'Accept-Language':'ru'}});
        const d=await r.json();
        setSuggestions(d.map(x=>({name:x.name||x.display_name.split(',')[0],full:x.display_name,lat:+x.lat,lng:+x.lon})));
      }catch{setSuggestions([]);}
    },450);
    return()=>clearTimeout(timer);
  },[query]);

  useEffect(()=>{
    if(!modal||!draft?.town?.trim()||draft.town.trim().length<2){setTownSuggestions([]);setTownSearchLoading(false);return;}
    let cancelled=false;
    const timer=setTimeout(async()=>{
      setTownSearchLoading(true);
      try{
        const q=[draft.town.trim(),draft.region?.trim(),'Россия'].filter(Boolean).join(', ');
        const response=await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=ru&limit=6&q=${encodeURIComponent(q)}`,{headers:{'Accept-Language':'ru'}});
        const results=await response.json();
        if(!cancelled)setTownSuggestions(results.map(item=>({name:item.name||item.display_name.split(',')[0],full:item.display_name,lat:Number(item.lat),lng:Number(item.lon),region:item.address?.state||item.address?.region||''})));
      }catch{if(!cancelled)setTownSuggestions([]);}
      finally{if(!cancelled)setTownSearchLoading(false);}
    },500);
    return()=>{cancelled=true;clearTimeout(timer);};
  },[modal,draft?.town,draft?.region]);

  const chooseDraftTown=(place)=>{
    setDraft(current=>({...current,town:place.name,region:current.region||place.region||'',lat:place.lat,lng:place.lng}));
    setTownSuggestions([]);
    setSelected({lat:place.lat,lng:place.lng,title:place.name,town:place.name,searchOnly:true});
    setNotice(`Найдено: ${place.full}. Координаты обновлены.`);
  };

  useEffect(()=>{if(!notice)return;const t=setTimeout(()=>setNotice(''),4200);return()=>clearTimeout(t);},[notice]);

  const sharePlace=async(place)=>{
    const url=new URL(window.location.href);
    url.search='';url.hash='';url.searchParams.set('place',place.id);
    const shareData={title:place.title,text:`Посмотри это место на карте «Карта наших мест»: ${place.title}`,url:url.toString()};
    try{
      if(navigator.share) await navigator.share(shareData);
      else if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(url.toString());setNotice('Ссылка на место скопирована. Можно отправлять её друзьям!');}
      else {window.prompt('Скопируй ссылку на место:',url.toString());}
    }catch(error){if(error?.name!=='AbortError')setNotice('Не удалось поделиться ссылкой. Попробуй ещё раз.');}
  };

  const buildRoute=async(place,mode='driving')=>{
    if(!place||place.lat==null||place.lng==null)return;
    if(!navigator.geolocation){setNotice('Браузер не поддерживает определение местоположения.');return;}
    setRouteBusy(true);setRoute(null);
    navigator.geolocation.getCurrentPosition(async(position)=>{
      const start=[position.coords.longitude,position.coords.latitude];
      const end=[Number(place.lng),Number(place.lat)];
      const service=mode==='walking'?'routed-foot':'routed-car';
      const profile=mode==='walking'?'driving':'driving';
      try{
        const response=await fetch(`https://routing.openstreetmap.de/${service}/route/v1/${profile}/${start[0]},${start[1]};${end[0]},${end[1]}?overview=full&geometries=geojson`);
        if(!response.ok)throw new Error('Сервис маршрутов временно недоступен.');
        const data=await response.json();
        if(!data.routes?.length)throw new Error('Не удалось построить маршрут до этой точки.');
        const found=data.routes[0];
        setRoute({coordinates:found.geometry.coordinates.map(([lng,lat])=>[lat,lng]),distance:found.distance,duration:found.duration,mode,placeId:place.id});
        setNotice('Маршрут построен. Синяя линия показывает путь до выбранного места.');
      }catch(error){setNotice(error.message||'Не удалось построить маршрут.');}
      finally{setRouteBusy(false);}
    },(error)=>{
      setRouteBusy(false);
      setNotice(error.code===1?'Разреши доступ к местоположению в браузере, чтобы построить маршрут.':'Не удалось определить твоё местоположение. Проверь настройки геолокации.');
    },{enableHighAccuracy:true,timeout:15000,maximumAge:60000});
  };

  useEffect(()=>{
    const sharedId=new URLSearchParams(window.location.search).get('place');
    if(!sharedId||!places.length)return;
    const sharedPlace=places.find(place=>String(place.id)===sharedId);
    if(sharedPlace){setSelected(sharedPlace);}
  },[places]);

  const visible=useMemo(()=>places.filter(p=>
    (category==='all'||(Array.isArray(p.categories)&&p.categories.length?p.categories:[p.category]).includes(category))&&
    (!query||`${p.title} ${p.town} ${p.region}`.toLowerCase().includes(query.toLowerCase()))&&
    (isModerator&&showHidden ? true : !p.is_hidden)
  ),[places,category,query,isModerator,showHidden]);

  const chooseTown=(s)=>{setQuery(s.name);setSuggestions([]);setSelected({lat:s.lat,lng:s.lng,title:s.name,town:s.name,searchOnly:true});};
  const beginPlacement=()=>{setChoosingLocation(false);setPlacing(true);setNotice('Нажми на карту в том месте, которое хочешь отметить.');};
  const beginAdd=(point=null)=>{
    setPlacing(false);setChoosingLocation(false);
    setDraft({lat:point?.lat??selected?.lat??null,lng:point?.lng??selected?.lng??null,town:selected?.town||'',region:'',title:'',description:'',category:'nature',categories:['nature']});
    setEditingPlace(null);setPhotos([]);setPhotoPreviews([]);setExistingPhotoUrls([]);setTownSuggestions([]);setModal(true);setAdding(false);
  };
  const beginEdit=(place)=>{
    setDraft({lat:place.lat,lng:place.lng,town:place.town||'',region:place.region||'',title:place.title||'',description:place.description||'',category:place.category||'nature',categories:(Array.isArray(place.categories)&&place.categories.length?place.categories:[place.category||'nature'])});
    setEditingPlace(place);
    const savedPhotos=Array.isArray(place.photo_urls)&&place.photo_urls.length?place.photo_urls:(place.photo_url?[place.photo_url]:[]);
    setPhotos([]);setPhotoPreviews([]);setExistingPhotoUrls(savedPhotos);
    setTownSuggestions([]);setModal(true);setAdding(false);
  };
  const chooseDraftLocation=()=>{setChoosingLocation(true);setModal(false);setPlacing(true);setNotice('Выбери новое положение точки на карте. Все заполненные поля сохранятся.');};
  const handleMapPick=(point)=>{
    if(choosingLocation){setDraft(current=>({...current,...point}));setChoosingLocation(false);setPlacing(false);setModal(true);setNotice('Координаты обновлены. Проверь точку и сохрани изменения.');}
    else beginAdd(point);
  };

  const resolveTownCoordinates=async(town,region='')=>{
    const q=[town,region,'Россия'].filter(Boolean).join(', ');
    const response=await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=ru&limit=1&q=${encodeURIComponent(q)}`,{headers:{'Accept-Language':'ru'}});
    if(!response.ok)throw new Error('Не удалось определить координаты города.');
    const results=await response.json();
    if(!results.length)return null;
    const found=results[0];
    return {lat:Number(found.lat),lng:Number(found.lon),name:found.name||town,region:found.address?.state||region};
  };

  const updateTownCoordinates=async()=>{
    if(!draft?.town?.trim())return;
    try{
      const found=await resolveTownCoordinates(draft.town,draft.region);
      if(!found){setNotice('Город не найден. Проверь название или выбери точку на карте.');return;}
      setDraft(current=>({...current,lat:found.lat,lng:found.lng,region:current.region||found.region||''}));
      setSelected({lat:found.lat,lng:found.lng,title:found.name,town:draft.town,searchOnly:true});
      setNotice(`Координаты города «${draft.town}» определены. При необходимости уточни точку на карте.`);
    }catch(error){setNotice(error.message||'Не удалось определить координаты города.');}
  };

  const savePlace=async(e)=>{
    e.preventDefault();
    if(!draft.title.trim()||!draft.description.trim()||!draft.town.trim()){setNotice('Заполни название, населённый пункт и описание.');return;}
    if(!supabase){setNotice('База данных не подключена.');return;}
    setAdding(true);
    try{
      let coordinates=(draft.lat!=null&&draft.lng!=null)?{lat:draft.lat,lng:draft.lng}:await resolveTownCoordinates(draft.town,draft.region);
      if(!coordinates){setNotice('Не удалось найти этот город. Выбери точку вручную на карте.');setAdding(false);return;}
      const uploadedUrls=[];
      for(const file of photos){
        const ext=file.name.split('.').pop().toLowerCase();
        const path=`${crypto.randomUUID()}.${ext}`;
        const {error:upErr}=await supabase.storage.from('place-photos').upload(path,file,{upsert:false,contentType:file.type});
        if(upErr)throw upErr;
        uploadedUrls.push(supabase.storage.from('place-photos').getPublicUrl(path).data.publicUrl);
      }
      const allPhotoUrls=[...existingPhotoUrls,...uploadedUrls];
      const photo_url=allPhotoUrls[0]||null;
      const selectedCategories=draft.categories?.length?draft.categories:[draft.category||'nature'];
      const payload={title:draft.title.trim(),town:draft.town.trim(),region:draft.region?.trim()||'',description:draft.description.trim(),category:selectedCategories[0],categories:selectedCategories,lat:coordinates.lat,lng:coordinates.lng,photo_url,photo_urls:allPhotoUrls};
      let data,error;
      if(editingPlace){
        ({data,error}=await supabase.from('places').update(payload).eq('id',editingPlace.id).select().single());
      }else{
        ({data,error}=await supabase.from('places').insert(payload).select().single());
      }
      if(error)throw error;
      setPlaces(p=>editingPlace?[data,...p.filter(x=>x.id!==data.id)]:[data,...p]);
      setSelected(data);setModal(false);setEditingPlace(null);
      setNotice(editingPlace?'Изменения сохранены.':'Место добавлено на карту. Спасибо, что делишься!');
    }catch(err){console.error(err);setNotice(err.message||'Не удалось сохранить место. Проверь настройки проекта.');}
    finally{setAdding(false);}
  };

  const handlePhoto=(fileList)=>{
    const files=Array.from(fileList||[]);
    if(!files.length)return;
    const valid=[];
    for(const file of files){
      if(!file.type.startsWith('image/')){setNotice('Можно загрузить только изображения.');continue;}
      if(file.size>5*1024*1024){setNotice(`Файл «${file.name}» больше 5 МБ и пропущен.`);continue;}
      valid.push(file);
    }
    if(valid.length){
      setPhotos(current=>[...current,...valid]);
      setPhotoPreviews(current=>[...current,...valid.map(file=>URL.createObjectURL(file))]);
    }
  };

  const toggleHidden=async(place)=>{
    if(!isModerator)return;
    const next=!place.is_hidden;
    const {data,error}=await supabase.from('places').update({is_hidden:next}).eq('id',place.id).select().single();
    if(error){setNotice(error.message||'Не удалось изменить видимость.');return;}
    setPlaces(p=>p.map(x=>x.id===place.id?data:x));setSelected(data);
    setNotice(next?'Публикация скрыта с общей карты.':'Публикация снова видна на карте.');
  };

  const deletePlace=async(place)=>{
    if(!isModerator)return;
    if(!window.confirm(`Удалить публикацию «${place.title}» без возможности восстановления?`))return;
    const {error}=await supabase.from('places').delete().eq('id',place.id);
    if(error){setNotice(error.message||'Не удалось удалить публикацию.');return;}
    setPlaces(p=>p.filter(x=>x.id!==place.id));setSelected(null);setNotice('Публикация удалена.');
  };

  const signIn=async(e)=>{
    e.preventDefault();
    if(!supabase){setNotice('Supabase не подключён.');return;}
    const entered=loginName.trim();
    const email=entered.toLowerCase()===MODERATOR_LOGIN?MODERATOR_EMAIL:entered;
    if(!email.includes('@')){setNotice('Для главного администратора введи email. Для модераторов — Activemoders.');return;}
    setLoginBusy(true);
    const {error}=await supabase.auth.signInWithPassword({email,password:loginPassword});
    setLoginBusy(false);
    if(error){setNotice('Не удалось войти. Проверь логин и пароль.');return;}
    setLoginOpen(false);setLoginName('');setLoginPassword('');setNotice('Вход выполнен. Проверяем права доступа…');
  };

  const signOut=async()=>{
    await supabase.auth.signOut();
    setRole(null);setShowHidden(false);setLoginOpen(false);setNotice('Ты вышла из панели управления.');
  };

  return <div className="app-shell">
    <header className="topbar">
      <a className="brand" href="#"><span className="brand-mark"><Compass size={23}/></span><span><b>Карта <span>наших мест</span></b><small>часть проекта «Активный отдых»</small></span></a>
      <div className="top-search"><Search size={18}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Найти город или место…" onKeyDown={e=>{if(e.key==='Escape')setSuggestions([]);}}/>{query&&<button className="clear-search" onClick={()=>{setQuery('');setSuggestions([]);}}><X size={15}/></button>}{suggestions.length>0&&<div className="suggestions">{suggestions.map((s,i)=><button key={i} onClick={()=>chooseTown(s)}><MapPin size={16}/><span><b>{s.name}</b><small>{s.full}</small></span></button>)}</div>}</div>
      <button className="add-top" onClick={()=>beginAdd()}><Plus size={18}/> Добавить место</button>
      {session?<div className="account-actions"><span className="role-label">{role==='owner'?'Администратор':role==='moderator'?'Модератор':'Вошли'}</span><button className="login-button signed-in" onClick={signOut}><LogOut size={16}/> Выйти</button></div>:<button className="login-button" onClick={()=>setLoginOpen(true)}><ShieldCheck size={17}/> Войти</button>}
      <button className="mobile-menu" onClick={()=>setMobilePanel(!mobilePanel)}><Menu/></button>
    </header>

    <main className="main-layout">
      <aside className={`sidebar ${mobilePanel?'show':''}`}>
        <div className="side-intro"><span className="eyebrow">АКТИВНЫЙ ОТДЫХ · НАШИ ОТКРЫТИЯ</span><h1>У каждого есть место,<br/><em>которым хочется поделиться</em></h1><p>Любимый парк, тихое озеро, необычный музей или маршрут выходного дня — добавляй места, которые вдохновляют.</p><button className="primary-btn" onClick={()=>beginAdd()}><Plus size={18}/> Добавить своё место</button></div>
        <div className="side-stats"><div><b>{places.length}</b><span>мест на карте</span></div><div><b>89</b><span>регионов страны</span></div></div>
        <div className="filter-head"><div><span className="eyebrow">ИССЛЕДУЙ</span><h2>Выбери настроение</h2></div><SlidersHorizontal size={17}/></div>
        <div className="category-list"><button className={`category-chip ${category==='all'?'chosen':''}`} onClick={()=>setCategory('all')}><span className="category-dot all-dot"><Compass size={15}/></span>Все места</button>{categories.map(c=>{const Icon=c.icon;return <button key={c.id} className={`category-chip ${category===c.id?'chosen':''}`} onClick={()=>setCategory(category===c.id?'all':c.id)}><span className="category-dot" style={{'--cat':c.color}}><Icon size={15}/></span>{c.name}</button>;})}</div>
        <div className="places-head"><div><span className="eyebrow">НА КАРТЕ</span><h2>Интересные места <small>{visible.length}</small></h2></div></div>
        {isModerator&&<div className="moderation-filter"><label><input type="checkbox" checked={showHidden} onChange={e=>setShowHidden(e.target.checked)}/> Показывать скрытые публикации</label></div>}
        <div className="place-list">{visible.slice(0,100).map(p=><button className={`place-row ${selected?.id===p.id?'is-selected':''}`} key={p.id} onClick={()=>{setSelected(p);setMobilePanel(false);}}><span className="place-thumb" style={{backgroundImage:p.photo_urls?.[0]||p.photo_url||p.photos?.[0]?`url(${p.photo_urls?.[0]||p.photo_url||p.photos[0]})`:''}}><MapPin size={20}/></span><span className="place-copy"><b>{p.title}{p.is_hidden?' · скрыто':''}</b><small>{p.town}{p.region?`, ${p.region}`:''}</small><span>{p.description}</span></span><ArrowUpRight size={16} className="row-arrow"/></button>)}{visible.length===0&&<div className="empty-list">Пока здесь нет мест. Стань первым, кто добавит точку!</div>}</div>
        <div className="side-footer"><span><span className="live-dot"/> Карта пополняется путешественниками</span><small>Картографические данные © OpenStreetMap</small></div>
      </aside>

      <section className="map-area">
        <div className="map-topline"><div className="map-caption"><span className="live-dot"/> <b>Карта наших мест</b><span>·</span><span>{places.length} точек</span></div><div className="map-actions"><button onClick={()=>{setCategory('all');setQuery('');setSelected(null);}}><LocateFixed size={16}/> Обзор</button><button className={`map-add ${placing?'placing':''}`} onClick={()=>{if(placing){setPlacing(false);setChoosingLocation(false);}else beginPlacement();}}><Plus size={16}/> Добавить метку</button></div></div>
        <MapContainer center={[61.5,95]} zoom={3.25} minZoom={2.5} maxZoom={17} scrollWheelZoom zoomControl={true} className="russia-map"><TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"/><RemoveLeafletPrefix/><ClickToPlace enabled={placing} onPick={handleMapPick}/>{visible.map(p=><Marker key={p.id} position={[p.lat,p.lng]} icon={iconFor(p.category,selected?.id===p.id)} eventHandlers={{click:()=>setSelected(p)}}><Popup><div className="popup-card"><b>{p.title}</b><span>{p.town}</span><button onClick={()=>setSelected(p)}>Открыть место</button></div></Popup></Marker>)}{route&&route.placeId===selected?.id&&<Polyline positions={route.coordinates} pathOptions={{color:'#3478d4',weight:5,opacity:.85}}/>}<FlyTo place={selected}/></MapContainer>
        <div className="map-hint"><span className="hint-icon"><MapPin size={16}/></span><span><b>Есть место, которым хочется поделиться?</b><small>Отметь его на карте — пусть о нём узнают другие!</small></span><button onClick={beginPlacement}>Добавить <ArrowUpRight size={15}/></button></div>
        {selected&&!selected.searchOnly&&<div className="detail-card"><button className="detail-close" onClick={()=>setSelected(null)}><X size={17}/></button><div className={`detail-image ${((selected.photo_urls?.[0]||selected.photo_url||selected.photos?.[0]))?'zoomable':''}`} onClick={()=>{const urls=selected.photo_urls?.length?selected.photo_urls:(selected.photo_url?[selected.photo_url]:(selected.photos||[]));if(urls.length)setLightbox({urls,index:0});}} style={{backgroundImage:(selected.photo_urls?.[0]||selected.photo_url||selected.photos?.[0])?`url(${selected.photo_urls?.[0]||selected.photo_url||selected.photos[0]})`:''}}>{!(selected.photo_urls?.[0]||selected.photo_url||selected.photos?.[0])&&<div className="image-placeholder"><Mountain size={35}/><span>Место ждёт свою фотографию</span></div>}{(selected.photo_urls?.length||selected.photo_url||selected.photos?.length)&&<span className="zoom-hint">Нажми, чтобы увеличить</span>}</div>{(()=>{const urls=selected.photo_urls?.length?selected.photo_urls:(selected.photo_url?[selected.photo_url]:(selected.photos||[]));return urls.length>1?<div className="detail-photo-strip">{urls.slice(1).map((url,index)=><button type="button" key={index} onClick={()=>setLightbox({urls,index:index+1})} aria-label={`Увеличить фотографию ${index+2}`}><img src={url} alt={`Фотография ${index+2}`}/></button>)}</div>:null;})()}<div className="detail-body"><span className="eyebrow">{(Array.isArray(selected.categories)&&selected.categories.length?selected.categories:[selected.category]).map(id=>categories.find(c=>c.id===id)?.name).filter(Boolean).join(' · ')||'ИНТЕРЕСНОЕ МЕСТО'}{selected.is_hidden?' · СКРЫТО':''}</span><h3>{selected.title}</h3><div className="detail-location"><MapPin size={14}/>{selected.town}{selected.region?`, ${selected.region}`:''}</div><p>{selected.description}</p><div className="detail-actions"><button type="button" className="share-place-btn" onClick={()=>sharePlace(selected)}><ArrowUpRight size={15}/> Поделиться</button><button type="button" className="route-place-btn" onClick={()=>buildRoute(selected,'driving')} disabled={routeBusy}><Compass size={15}/> {routeBusy?'Строим маршрут…':'Как добраться'}</button></div>{route&&route.placeId===selected.id&&<div className="route-info"><b>Маршрут построен</b><span>{(route.distance/1000).toFixed(1)} км · около {Math.max(1,Math.round(route.duration/60))} мин на автомобиле</span><button type="button" onClick={()=>setRoute(null)}>Убрать маршрут</button></div>}<div className="detail-bottom"><button type="button" className={`like-button ${likedPlaceIds.includes(selected.id)?'liked':''}`} onClick={()=>toggleLike(selected)} disabled={likeBusy} title={likedPlaceIds.includes(selected.id)?'Убрать лайк':'Поставить лайк'}><Heart size={17} fill={likedPlaceIds.includes(selected.id)?'currentColor':'none'}/><b>{likeCounts[selected.id]||0}</b><span>{likedPlaceIds.includes(selected.id)?'Нравится':'Нравится?'}</span></button><button onClick={()=>{setSelected(null);beginAdd();}}>Добавить рядом <Plus size={14}/></button></div>
          {isModerator&&<div className="moderator-tools"><button onClick={()=>beginEdit(selected)}><Pencil size={15}/> Редактировать</button><button onClick={()=>toggleHidden(selected)}>{selected.is_hidden?<Eye size={15}/>:<EyeOff size={15}/>} {selected.is_hidden?'Показать':'Скрыть'}</button><button className="danger-action" onClick={()=>deletePlace(selected)}><Trash2 size={15}/> Удалить</button></div>}
        </div></div>}
      </section>
    </main>

    {modal&&draft&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget){setModal(false);setEditingPlace(null);}}}><form className="add-modal" onSubmit={savePlace}><div className="modal-head"><div><span className="eyebrow">{editingPlace?'РЕДАКТИРОВАНИЕ ПУБЛИКАЦИИ':'ТВОЁ МЕСТО НА КАРТЕ'}</span><h2>{editingPlace?'Изменить место':'Поделись своим местом'}</h2><p>{editingPlace?'Исправь информацию и сохрани изменения.':'Расскажи, почему это место стоит посетить и чем оно тебе запомнилось.'}</p></div><button type="button" className="detail-close" onClick={()=>{setModal(false);setEditingPlace(null);}}><X/></button></div>
      <label className="field-label">Как называется место?<input required maxLength="90" value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})} placeholder="Например, смотровая площадка…"/></label>
      <div className="field-label town-field">В каком населённом пункте находится?<input required maxLength="100" value={draft.town} onChange={e=>{setDraft({...draft,town:e.target.value,lat:null,lng:null});setSelected(null);}} placeholder="Начни вводить город или посёлок…"/>{townSearchLoading&&<small className="field-hint">Ищем населённый пункт…</small>}{townSuggestions.length>0&&<div className="town-suggestions">{townSuggestions.map((place,index)=><button type="button" key={`${place.lat}-${place.lng}-${index}`} onClick={()=>chooseDraftTown(place)}><strong>{place.name}</strong><small>{place.full}</small></button>)}</div>}{draft.lat==null&&draft.town.trim().length>=2&&!townSearchLoading&&townSuggestions.length===0&&<small className="field-hint">Не нашли? Уточни название или выбери точку вручную на карте.</small>}</div>
      <label className="field-label">Регион <input maxLength="100" value={draft.region||''} onChange={e=>setDraft({...draft,region:e.target.value,lat:null,lng:null})} onBlur={updateTownCoordinates} placeholder="Например, Ростовская область"/></label>
      <div className="field-label">Метки <span className="optional">можно выбрать несколько</span><div className="modal-categories">{categories.map(c=><button type="button" key={c.id} className={(draft.categories||[draft.category]).includes(c.id)?'selected':''} onClick={()=>setDraft(current=>{const currentCats=current.categories||[current.category||'nature'];const next=currentCats.includes(c.id)?currentCats.filter(id=>id!==c.id):[...currentCats,c.id];return {...current,categories:next,category:next[0]||current.category};})}>{c.name}</button>)}</div></div>
      <label className="field-label">Почему сюда стоит приехать?<textarea required maxLength="600" rows="3" value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})} placeholder="Что здесь особенного? Что понравилось именно тебе?"/></label>
      <div className="field-label">Фотографии <span className="optional">необязательно · до 5 МБ каждая</span><label className="upload-box multi-upload"><ImagePlus size={25}/><b>Выбрать фотографии</b><small>Можно выбрать несколько файлов · JPG, PNG или WEBP</small><input type="file" accept="image/*" multiple onChange={e=>{handlePhoto(e.target.files);e.target.value='';}}/></label>
        {(existingPhotoUrls.length>0||photoPreviews.length>0)&&<div className="photo-preview-grid">
          {existingPhotoUrls.map((url,index)=><div className="photo-preview-item" key={`old-${index}`}><img src={url} alt={`Фото ${index+1}`}/><button type="button" onClick={()=>setExistingPhotoUrls(items=>items.filter((_,i)=>i!==index))} aria-label="Убрать фотографию"><X size={14}/></button></div>)}
          {photoPreviews.map((url,index)=><div className="photo-preview-item" key={`new-${index}`}><img src={url} alt={`Новое фото ${index+1}`}/><button type="button" onClick={()=>{setPhotos(items=>items.filter((_,i)=>i!==index));setPhotoPreviews(items=>items.filter((_,i)=>i!==index));}} aria-label="Убрать фотографию"><X size={14}/></button></div>)}
        </div>}</div>
      <div className="coords-picker"><div className="coords-note"><MapPin size={15}/> {draft.lat!=null&&draft.lng!=null?`Координаты: ${draft.lat.toFixed(4)}, ${draft.lng.toFixed(4)}`:'Координаты ещё не определены — введи город или выбери точку на карте.'}</div><button type="button" className="pick-coords-btn" onClick={chooseDraftLocation}><LocateFixed size={15}/> Выбрать точку на карте</button></div>
      <button className="submit-btn" disabled={adding}>{adding?(editingPlace?'Сохраняем…':'Публикуем…'):<><Plus size={18}/>{editingPlace?'Сохранить изменения':'Опубликовать место'}</>}</button>
      <small className="privacy-note">Публикуя место, ты подтверждаешь, что описание и фото не нарушают права других людей.</small>
    </form></div>}

    {lightbox&&<div className="photo-lightbox" onMouseDown={e=>{if(e.target===e.currentTarget)setLightbox(null);}}><button type="button" className="lightbox-close" onClick={()=>setLightbox(null)} aria-label="Закрыть"><X size={24}/></button>{lightbox.urls.length>1&&<button type="button" className="lightbox-nav lightbox-prev" onClick={()=>setLightbox(current=>({...current,index:(current.index-1+current.urls.length)%current.urls.length}))} aria-label="Предыдущее фото">‹</button>}<img src={lightbox.urls[lightbox.index]} alt={`Фотография ${lightbox.index+1} из ${lightbox.urls.length}`} onClick={e=>e.stopPropagation()}/>{lightbox.urls.length>1&&<button type="button" className="lightbox-nav lightbox-next" onClick={()=>setLightbox(current=>({...current,index:(current.index+1)%current.urls.length}))} aria-label="Следующее фото">›</button>}<div className="lightbox-counter">{lightbox.index+1} / {lightbox.urls.length}</div></div>}

    {loginOpen&&<div className="modal-backdrop login-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setLoginOpen(false);}}><form className="login-modal" onSubmit={signIn}><button type="button" className="detail-close login-close" onClick={()=>setLoginOpen(false)}><X size={17}/></button><div className="login-icon"><LockKeyhole size={25}/></div><span className="eyebrow">ЗАКРЫТЫЙ ДОСТУП</span><h2>Вход для команды</h2><p>Войди, чтобы управлять публикациями на карте.</p><label className="field-label">Логин или email<input autoComplete="username" value={loginName} onChange={e=>setLoginName(e.target.value)} placeholder="Введите логин или email" required/></label><label className="field-label">Пароль<input type="password" autoComplete="current-password" value={loginPassword} onChange={e=>setLoginPassword(e.target.value)} placeholder="Введите пароль" required/></label><button className="submit-btn" disabled={loginBusy}>{loginBusy?'Проверяем…':'Войти'}</button><small className="privacy-note">Доступ к инструментам определяется ролью аккаунта.</small></form></div>}

    {notice&&<div className="toast"><CheckCircle2 size={18}/>{notice}<button onClick={()=>setNotice('')}><X size={15}/></button></div>}
    <footer className="mobile-footer"><span>Карта наших мест</span><span>Открывай. Путешествуй. Делись.</span></footer>
  </div>;
}

createRoot(document.getElementById('root')).render(<App/>);
