/* Group only display cards; individual structured responsibilities remain editable. */
(() => {
  'use strict';
  function group(credits){
    const people=new Map(),result=[];
    for(const credit of credits||[]){
      const id=credit.person_id||credit.person?.id;
      let item=id?people.get(id):null;
      if(!item){item={...credit,person_id:id,roles:[]};result.push(item);if(id)people.set(id,item);}
      if(!item.person&&credit.person)item.person=credit.person;
      if(!item.roles.some(role=>role.role===credit.role&&(role.character||'')===(credit.character||'')))item.roles.push({role:credit.role,character:credit.character||''});
    }
    return result;
  }
  const api={group};if(typeof module!=='undefined')module.exports=api;else window.ShirosArtCredits=api;
})();
