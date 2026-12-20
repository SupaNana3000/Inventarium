// Le rang reste global même lorsque la galerie est filtrée.
function numberSpecs(items) {
  const ranks = new Map(items.slice().sort((a,b) => a.created-b.created)
    .map((item,i) => [item,String(i+1).padStart(3,'0')]));
  return item => ranks.get(item);
}

async function readFiches(sb, owner, local) {
  const rows = [];
  let cursor;
  // Les dates viennent aussi d'appareils hors ligne. Comparer chaque version
  // évite de perdre une modification arrivée en retard.
  const incremental = local && local.size >= 100;
  for (;;) {
    let q = sb.from('fiches').select(incremental ? 'id,updated_at,deleted' : 'id,updated_at,deleted,private,data')
      .eq('owner',owner).order('id').limit(500);
    if (!local) q = q.eq('deleted',false);
    if (cursor) q = q.gt('id',cursor);
    const {data,error} = await q;
    if (error) throw error;
    if (!data.length) break;
    cursor = data.at(-1).id;
    if (!incremental) rows.push(...data);
    else {
      const ids = [];
      for (const row of data) {
        if (row.deleted) rows.push(row);
        else if (!local.has(row.id) || Date.parse(row.updated_at)>local.get(row.id)) ids.push(row.id);
      }
      while (ids.length) {
        const batch = await sb.from('fiches').select('id,updated_at,deleted,private,data')
          .eq('owner',owner).in('id',ids.splice(0,50));
        if (batch.error) throw batch.error;
        rows.push(...batch.data);
      }
    }
    if (data.length < 500) break;
  }
  return rows;
}

// Suppression locale et journal de reprise dans une seule transaction.
function removeLocal(db,mem,f,owner) {
  const photos = (f.photos || []).map(p=>p.id);
  const job = owner && !f.demo && {
    id:'delete:'+owner+':'+f.id, owner, key:f.id, photos,
    specimen:f.kind==='specimen', date:new Date().toISOString()
  };
  if (!db) {
    if (job) mem.meta.set(job.id,job);
    mem.fiches.delete(f.id);
    photos.forEach(id=>mem.photos.delete(id));
    return Promise.resolve();
  }
  return new Promise((resolve,reject)=>{
    const t=db.transaction(['meta','fiches','photos'],'readwrite');
    t.oncomplete=()=>resolve();
    t.onabort=()=>reject(t.error);
    if (job) t.objectStore('meta').put(job);
    t.objectStore('fiches').delete(f.id);
    photos.forEach(id=>t.objectStore('photos').delete(id));
  });
}

async function sendDeletion(sb,job) {
  const ids = [job.key];
  if (job.specimen) ids.push('geo:'+job.key);
  const {error}=await sb.from('fiches').upsert(ids.map(id=>({
    owner:job.owner,id,data:{},private:true,deleted:true,updated_at:job.date
  })));
  if (error) throw error;
  if (job.photos.length) {
    const result=await sb.storage.from('photos').remove(job.photos.map(id=>job.owner+'/'+id+'.jpg'));
    if (result.error) throw result.error;
  }
}
