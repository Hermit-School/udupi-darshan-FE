import {adPhone, LocalAdvertisement} from '../content/ad-tiers';
import {AdPricing,normalizeAdPricing} from '../content/ad-pricing';
import { of, switchMap, map, catchError, timeout } from 'rxjs';
import { CommunityEvent } from './events.service';
import { istDay } from '../util/ist-date';
import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpContext } from '@angular/common/http';
import { API_BASE_URL } from 'src/constants/routes';
import { BACKGROUND_REQUEST } from './background-request';
export type HomeKind = 'nature'|'culture'|'food'|'story'|'events'|'ads';
export type Zone = 'hero'|'features'|'sponsors';
export interface HomeRef {kind:HomeKind;id:number;imageIndex:number;}
export interface HomeCard {kind:HomeKind;id:number;title:string;summary:string;images:string[];href:string|null;internalHref?:string|null;website?:string|null;image:string|null;eventDate?:string|null;eventEndDate?:string|null;}
export interface HomeLayout {title:string;intro:string;sectionTitle:string;hero:HomeRef|null;features:HomeRef[];sponsors:HomeRef[];sponsorsPerRow?:number;sponsorsTitle?:string;adPricing?:AdPricing;}
export interface HomeState {version:number;draft:HomeLayout;published:boolean;}
export interface HomeView {configured:boolean;title:string;intro:string;sectionTitle:string;hero:HomeCard|null;features:HomeCard[];sponsors:HomeCard[];sponsorsPerRow?:number;sponsorsTitle?:string;adPricing?:AdPricing;}
@Injectable({providedIn:'root'})
export class HomepageService {
 private http=inject(HttpClient);private url=API_BASE_URL+'/v1/admin/landing-layout';
 state(){return this.http.get<HomeState>(this.url);}
 cards(){return this.http.get<HomeCard[]>(this.url+'/cards');}
 save(version:number,layout:HomeLayout){return this.http.put<HomeState>(this.url+'/draft',{version,layout});}
 publish(version:number){return this.http.post<HomeState>(this.url+'/publish',{version});}
 pricing(){return this.http.get<HomeView>(API_BASE_URL+'/v1/landing-layout',{context:new HttpContext().set(BACKGROUND_REQUEST,true)}).pipe(map(view=>normalizeAdPricing(view?.adPricing)));}
 // Homepage cards lack business details. Fetch once in the background only when ads are shown.
 publicAdPhones(){
  return this.http.get<LocalAdvertisement[]>(API_BASE_URL+'/v1/ads',{
   context:new HttpContext().set(BACKGROUND_REQUEST,true)
  }).pipe(timeout(8000),map(ads=>{
   const phones = new Map<number,string>();
   for(const ad of Array.isArray(ads) ? ads : []){
    const phone = adPhone(ad?.business?.phone);
    if(phone && Number.isSafeInteger(ad?.id)) phones.set(ad.id,phone);
   }
   return phones;
  }),catchError(()=>of(new Map<number,string>())));
 }
 publicLayout(){
  const options={context:new HttpContext().set(BACKGROUND_REQUEST,true)};
  return this.http.get<HomeView>(API_BASE_URL+'/v1/landing-layout',options).pipe(switchMap(view=>{
   const cards=[view.hero,...(view.features||[]),...(view.sponsors||[])];
   if(!cards.some(card=>card?.kind==='events' && (!card.eventDate || !istDay(card.eventDate)))) return of(view);
   return this.http.get<CommunityEvent[]>(API_BASE_URL+'/v1/events',options).pipe(timeout(5000),catchError(()=>of([] as CommunityEvent[])),map(events=>{
    const dates=new Map((Array.isArray(events)?events:[]).map(event=>[event.id,event.details]));
    const fill=(card:HomeCard):HomeCard=>{
     const details=card.kind==='events' ? dates.get(card.id) : undefined;
     return details ? {...card,eventDate:card.eventDate && istDay(card.eventDate) ? card.eventDate : details.startsOn,eventEndDate:card.eventEndDate || details.endsOn} : card;
    };
    return {...view,hero:view.hero?fill(view.hero):null,features:(view.features||[]).map(fill),sponsors:(view.sponsors||[]).map(fill)};
   }));
  }));
 }
}
