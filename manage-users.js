"use strict";
(function(){
 const $=UI.$, esc=UI.esc;
 const actor=UI.guard(["admin","staff"],"User management is available to administrators and staff only.");
 if(!actor) return;
 UI.manageTabs("manage-users.html");
 const isAdmin=actor.role==="admin";
 $("#permission-note").textContent=isAdmin
   ? "Administrator access: you can block or unblock customer and staff accounts. Administrator accounts are protected."
   : "Staff access: you can block or unblock customer accounts only. Staff and administrator accounts are not available for changes.";
 function visibleAccounts(){
   return BK.users.all().filter(u=>u.role==="customer" || (isAdmin && u.role==="staff"));
 }
 function render(){
   const q=$("#account-search").value.trim().toLowerCase();
   const role=$("#role-filter").value, status=$("#status-filter").value;
   const rows=visibleAccounts().filter(u=>{
     const matchesText=[u.name,u.email].some(v=>String(v||"").toLowerCase().includes(q));
     const matchesRole=!role || u.role===role;
     const matchesStatus=!status || (status==="blocked" ? u.blocked===true : u.blocked!==true && u.active!==false);
     return matchesText && matchesRole && matchesStatus;
   });
   $("#account-count").textContent=rows.length+" account"+(rows.length===1?"":"s")+" shown";
   $("#accounts-table").innerHTML=rows.length?rows.map(u=>{
     const blocked=u.blocked===true;
     return "<tr><td><strong>"+esc(u.name)+"</strong></td><td>"+esc(u.email)+"</td><td>"+esc(u.role)+"</td><td><span class=\"account-status "+(blocked?"blocked":"active")+"\">"+(blocked?"Blocked":"Active")+"</span></td><td><button type=\"button\" class=\"btn sm "+(blocked?"outline":"danger")+" user-action\" data-account-action=\""+(blocked?"unblock":"block")+"\" data-account-id=\""+esc(u.id)+"\">"+(blocked?"Unblock":"Block")+"</button></td></tr>";
   }).join(""):"<tr><td colspan=\"5\" class=\"empty-cell\">No accounts match your search.</td></tr>";
 }
 $("#accounts-table").addEventListener("click",e=>{
   const btn=e.target.closest("[data-account-action]"); if(!btn)return;
   const id=btn.dataset.accountId, action=btn.dataset.accountAction, target=BK.users.byId(id);
   if(!target)return;
   const verb=action==="block"?"block":"unblock";
   if(!window.confirm("Are you sure you want to "+verb+" "+target.name+"?"))return;
   const result=action==="block"?BK.users.blockAccount(actor.id,id):BK.users.unblockAccount(actor.id,id);
   if(!result.ok){UI.toast(result.error||"The action could not be completed.","error");return;}
   UI.toast(target.name+" has been "+(action==="block"?"blocked.":"unblocked."),"success");
   render();
 });
 ["#account-search","#role-filter","#status-filter"].forEach(sel=>$(sel).addEventListener(sel==="#account-search"?"input":"change",render));
 window.addEventListener("storage",e=>{if(!e.key||e.key==="bk_users")render();});
 render();
})();
