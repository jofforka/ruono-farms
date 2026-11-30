import { catalogue } from "./runo-catalogue.js";

const CART_STORAGE_KEY = "runoFarmsCart";
const WISHLIST_STORAGE_KEY = "runoFarmsWishlist";
const RECENT_STORAGE_KEY = "runoFarmsRecentlyViewed";
const RUONO_ASSET_VERSION = "20260927-b04";

let products=[], cart=loadCart(), wishlist=loadWishlist(), selectedQuantities={}, selectedVariants={}, currentCategory="all", currentSource="fresh", activeModalProductId=null, activeModalImageIndex=0;
const CATEGORY_ORDER = ["meat", "poultry", "fish", "pantry", "grill", "dried"];
const CATEGORY_LABELS = { meat: "Meat & Custom Cuts", poultry: "Poultry", fish: "Fish", pantry: "Pantry", grill: "Grill", dried: "Dried & Ready Protein" };
const productGrid=document.getElementById("productGrid"), featuredGrid=document.getElementById("featuredGrid"), searchInput=document.getElementById("searchInput"), categoryFilters=document.getElementById("categoryFilters"), catalogueTitle=document.getElementById("catalogueTitle"), catalogueIntro=document.getElementById("catalogueIntro");
const cartItems=document.getElementById("cartItems"), cartTotal=document.getElementById("cartTotal"), cartCount=document.getElementById("cartCount"), navCartCount=document.getElementById("navCartCount"), floatingCartCount=document.getElementById("floatingCartCount"), bottomCartCount=document.getElementById("bottomCartCount");
const checkoutPreview=document.getElementById("checkoutPreview"), checkoutTotal=document.getElementById("checkoutTotal");
const floatingCartBtn=document.getElementById("floatingCartBtn"), bottomCartBtn=document.getElementById("bottomCartBtn"), miniCart=document.getElementById("miniCart"), miniCartOverlay=document.getElementById("miniCartOverlay"), closeMiniCartBtn=document.getElementById("closeMiniCartBtn"), miniCartItems=document.getElementById("miniCartItems"), miniCartTotal=document.getElementById("miniCartTotal");
const mobileMenuBtn=document.getElementById("mobileMenuBtn"), mainNav=document.getElementById("mainNav"), clearCartBtn=document.getElementById("clearCartBtn"), farmersMarketForm=document.getElementById("farmersMarketForm");

function loadCart(){try{return JSON.parse(localStorage.getItem(CART_STORAGE_KEY))||[]}catch{return[]}}
function saveCart(){localStorage.setItem(CART_STORAGE_KEY,JSON.stringify(cart))}
function loadWishlist(){try{return JSON.parse(localStorage.getItem(WISHLIST_STORAGE_KEY))||[]}catch{return[]}}
function saveWishlist(){localStorage.setItem(WISHLIST_STORAGE_KEY,JSON.stringify(wishlist))}
function rememberViewed(p){try{let r=JSON.parse(localStorage.getItem(RECENT_STORAGE_KEY)||"[]");r=[{id:p.id,name:p.name,imageUrl:p.imageUrl||p.image||"runo-logo.png",price:p.price||0,category:p.category||""},...r.filter(x=>String(x.id)!==String(p.id))].slice(0,12);localStorage.setItem(RECENT_STORAGE_KEY,JSON.stringify(r));}catch{}}
function normalizeSearch(v){return String(v||"").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g," ").trim()}
function productSource(product){
  const explicit=String(product?.source||"").toLowerCase();
  if(explicit==="wholesale")return "wholesale";
  return "fresh";
}
function sourceLabel(source){return source==="wholesale"?"Wholesale Products":"Fresh Products"}
function formatNaira(amount){return new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0}).format(amount||0)}
function normalizeImageUrl(url){if(!url)return"runo-logo.png";const clean=String(url).trim();const file=clean.match(/drive\.google\.com\/file\/d\/([^/]+)/);if(file?.[1])return`https://drive.google.com/thumbnail?id=${file[1]}&sz=w1000`;const id=clean.match(/[?&]id=([^&]+)/);if(clean.includes("drive.google.com")&&id?.[1])return`https://drive.google.com/thumbnail?id=${id[1]}&sz=w1000`;if(clean.startsWith("assets/ruono-products/")){const separator=clean.includes("?")?"&":"?";return clean.includes(`v=${RUONO_ASSET_VERSION}`)?clean:`${clean}${separator}v=${RUONO_ASSET_VERSION}`}return clean}
function toast(msg){const el=document.getElementById("cartToast");if(!el)return;el.textContent=msg;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),1600)}

function initHeroSlider(){const slides=[...document.querySelectorAll(".heroSlide")],dotsWrap=document.getElementById("heroDots"),prevBtn=document.querySelector(".heroPrev"),nextBtn=document.querySelector(".heroNext");if(!slides.length||!dotsWrap)return;let current=0,timer=null;dotsWrap.innerHTML=slides.map((_,i)=>`<button type="button" data-slide="${i}"></button>`).join("");const dots=[...dotsWrap.querySelectorAll("button")];function show(i){current=(i+slides.length)%slides.length;slides.forEach((s,x)=>s.classList.toggle("active",x===current));dots.forEach((d,x)=>d.classList.toggle("active",x===current))}function restart(){if(timer)clearInterval(timer);timer=setInterval(()=>show(current+1),5500)}prevBtn?.addEventListener("click",()=>{show(current-1);restart()});nextBtn?.addEventListener("click",()=>{show(current+1);restart()});dots.forEach(d=>d.addEventListener("click",()=>{show(Number(d.dataset.slide));restart()}));show(0);restart()}

function loadProducts(){
  products = catalogue;
  applyUrlCategory();
  updateSourceUi();
  renderCategoryFilters();
  renderProducts();
  renderFeatured();
  const button = document.getElementById("loadMoreProductsBtn");
  if (button) button.hidden = true;
}
window.loadMoreProducts = loadProducts;
function applyUrlCategory(){
  const params=new URLSearchParams(location.search),cat=params.get("category"),source=params.get("source");
  if(source==="fresh"||source==="wholesale")currentSource=source;
  if(cat)currentCategory=cat;
}
function updateSourceUi(){
  document.querySelectorAll(".catalogueSourceBtn").forEach(btn=>{
    const active=btn.dataset.source===currentSource;
    btn.classList.toggle("active",active);
    btn.setAttribute("aria-selected",String(active));
  });
  if(catalogueTitle)catalogueTitle.textContent=sourceLabel(currentSource);
  if(catalogueIntro)catalogueIntro.textContent=currentSource==="wholesale"
    ?"Browse Runo Farms products with bulk sizes, cartons, and meat shares."
    :"Browse Runo Farms-managed products and fresh essentials.";
}
function renderCategoryFilters(){
  if(!categoryFilters)return;
  const list=products.filter(p=>currentSource==="fresh"||p.variants.some(variant=>/quarter|half|carton|full|bag|slot/i.test(variant.name)));
  const categories=[...new Set(list.map(p=>String(p.category||"other").toLowerCase()).filter(Boolean))]
    .sort((a,b)=>categoryRank(a)-categoryRank(b)||categoryLabel(a).localeCompare(categoryLabel(b)));
  if(currentCategory!=="all"&&!categories.includes(String(currentCategory).toLowerCase()))currentCategory="all";
  categoryFilters.innerHTML=[{key:"all",label:"All"},...categories.map(key=>({key,label:categoryLabel(key)}))]
    .map(item=>`<button class="filter ${currentCategory===item.key?"active":""}" data-category="${item.key}" type="button">${item.label}</button>`).join("");
}
function getSelectedQuantity(id){return selectedQuantities[id]||1}
function availableVariants(product){return (product?.variants||[]).filter(v=>v.isActive!==false)}
function getSelectedVariant(product){if(!product?.hasVariants)return null;const variants=availableVariants(product),vid=selectedVariants[product.id]||variants[0]?.id;return variants.find(v=>String(v.id)===String(vid))||variants[0]||null}
window.selectVariant=(id,vid)=>{selectedVariants[id]=vid;renderProducts();renderFeatured();if(String(activeModalProductId)===String(id)){activeModalImageIndex=0;refreshProductModal()}};
window.increaseProductQty=id=>{const p=products.find(x=>String(x.id)===String(id));if(!p)return;const v=getSelectedVariant(p),stock=v?Number(v.stock||0):Number(p.stock||0),q=getSelectedQuantity(id);if(stock&&q>=stock){alert("The preview supports up to 99 units per line.");return}selectedQuantities[id]=q+1;renderProducts();renderFeatured();if(String(activeModalProductId)===String(id))refreshProductModal()};
window.decreaseProductQty=id=>{selectedQuantities[id]=Math.max(1,getSelectedQuantity(id)-1);renderProducts();renderFeatured();if(String(activeModalProductId)===String(id))refreshProductModal()};
window.toggleWishlist=id=>{wishlist=wishlist.includes(id)?wishlist.filter(x=>x!==id):[...wishlist,id];saveWishlist();renderProducts();renderFeatured();toast(wishlist.includes(id)?"Added to wishlist":"Removed from wishlist")};

function productCard(p){const v=getSelectedVariant(p),q=getSelectedQuantity(p.id),price=v?Number(v.price||0):Number(p.price||0),stock=v?Number(v.stock||0):Number(p.stock||0),img=normalizeImageUrl(v?.imageUrl||p.imageUrl||p.image),tag=p.variantLabel?`${p.variantLabel}s`:p.hasVariants?"Options":p.category,wished=wishlist.includes(p.id),stockClass=stock<=Number(p.lowStockThreshold||5)?"stockText low":"stockText",source=productSource(p);const variantHtml=p.hasVariants&&availableVariants(p).length?`<div class="variantBox"><label for="variant-${p.id}">${p.variantLabel||"Size"}</label><select id="variant-${p.id}" aria-label="Choose ${p.variantLabel||"size"} for ${p.name}" onchange="selectVariant('${p.id}',this.value)">${availableVariants(p).map(x=>`<option value="${x.id}" ${v?.id===x.id?"selected":""}>${x.name} — ${Number(x.price)>1?formatNaira(Number(x.price)):"Price being confirmed"}</option>`).join("")}</select></div>`:"";return `<div class="card"><button class="productImage productImageButton" type="button" onclick="openProductModal('${p.id}')"><img src="${img}" alt="${p.name}" onerror="this.src='runo-logo.png'"><span class="imageHint">View</span></button><div class="cardBody"><div class="productBadges">${source==="wholesale"?'<span class="productBadge wholesaleBadge">Wholesale</span>':''}${(p.isFeatured||p.featured)?'<span class="productBadge">Featured</span>':''}${stock<=Number(p.lowStockThreshold||5)&&stock>0?'<span class="productBadge">Low</span>':''}</div><div class="productMeta"><h3>${p.name}</h3><span class="categoryTag">${tag}</span></div><div class="ratingLine">★★★★★</div>${variantHtml}${!p.hasVariants&&p.packSize?`<p class="productPackSize">Size: ${p.packSize}</p>`:""}<p class="price">${price>1?formatNaira(price):"Price being confirmed"}</p><p class="${stockClass}">${stock>0?`Ask about availability`:"Out of Stock"}</p><div class="quantityRow"><button class="qtyBtn" onclick="decreaseProductQty('${p.id}')" type="button">−</button><div class="qtyDisplay">${q}</div><button class="qtyBtn" onclick="increaseProductQty('${p.id}')" type="button">+</button></div><div class="productActionRow"><button class="wishlistBtn ${wished?'active':''}" onclick="toggleWishlist('${p.id}')" type="button">♥</button><button class="btn addBtn" onclick="addToCart('${p.id}')" type="button" ${stock<=0||price<=1?"disabled":""}>${price<=1?"Price unavailable":"🛒 Add"}</button></div></div></div>`}
function categoryRank(category){const i=CATEGORY_ORDER.indexOf(String(category||"").toLowerCase());return i<0?CATEGORY_ORDER.length:i}
function categoryLabel(category){const key=String(category||"").toLowerCase();return CATEGORY_LABELS[key]||String(category||"Other").replace(/[-_]+/g," ").replace(/\b\w/g,m=>m.toUpperCase())}
function productSearchText(p){
  const variants=availableVariants(p).map(v=>`${v.name||""} ${v.sku||""}`).join(" ");
  return normalizeSearch([
    p.name,p.category,p.sku,p.brand,p.packSize,p.productNote,
    ...(Array.isArray(p.searchAliases)?p.searchAliases:[]),variants
  ].filter(Boolean).join(" "));
}
function getFiltered(){
  const term=normalizeSearch(searchInput?.value||"");
  return products.filter(p=>{
    const sourceOk=Boolean(term)||currentSource==="fresh"||p.variants.some(variant=>/quarter|half|carton|full|bag|slot/i.test(variant.name));
    const categoryOk=currentCategory==="all"||String(p.category||"").toLowerCase()===String(currentCategory).toLowerCase();
    return sourceOk&&categoryOk&&(!term||productSearchText(p).includes(term));
  }).sort((a,b)=>categoryRank(a.category)-categoryRank(b.category)||categoryLabel(a.category).localeCompare(categoryLabel(b.category))||String(a.name||"").localeCompare(String(b.name||"")));
}
function groupedProductHtml(list){
  const groups=new Map();
  list.forEach(p=>{const key=String(p.category||"other").toLowerCase();if(!groups.has(key))groups.set(key,[]);groups.get(key).push(p)});
  return [...groups.entries()]
    .sort((a,b)=>categoryRank(a[0])-categoryRank(b[0])||categoryLabel(a[0]).localeCompare(categoryLabel(b[0])))
    .map(([category,items])=>`<div class="catalogueCategoryHeader"><span>${categoryLabel(category)}</span><small>${items.length} product${items.length===1?"":"s"}</small></div>${items.map(productCard).join("")}`)
    .join("");
}
function renderProducts(){
  if(!productGrid)return;
  const filtered=getFiltered(),term=(searchInput?.value||"").trim();
  if(filtered.length){
    productGrid.innerHTML=(currentCategory==="all"||term)?groupedProductHtml(filtered):filtered.map(productCard).join("");
  }else{
    const emptyTitle=term?"No matching products":currentSource==="wholesale"?"Wholesale products are being connected":"No products found";
    const emptyText=term?"Check the spelling or try a shorter product name.":currentSource==="wholesale"?"Ask Runo Farms about bulk orders.":"Try another category.";
    productGrid.innerHTML=`<div class="emptyState premiumEmpty sourceEmptyState"><strong>${emptyTitle}</strong><br><span>${emptyText}</span></div>`;
  }
}
function renderFeatured(){if(!featuredGrid)return;const featured=products.filter(p=>p.isFeatured||p.featured).slice(0,8),display=(featured.length?featured:products).slice(0,8);featuredGrid.innerHTML=display.length?display.map(productCard).join(""):'<div class="emptyState">No featured products yet.</div>'}

window.addToCart=id=>{const p=products.find(x=>String(x.id)===String(id));if(!p)return;const v=getSelectedVariant(p),q=getSelectedQuantity(id),cartId=v?`${p.id}__${v.id}`:p.id,price=v?Number(v.price||0):Number(p.price||0),stock=v?Number(v.stock||0):Number(p.stock||0),name=v?`${p.name} - ${v.name}`:p.name,img=normalizeImageUrl(v?.imageUrl||p.imageUrl||p.image);if(price<=1){alert("This product price is being confirmed. Please choose another item or contact Runo Farms.");return}const existing=cart.find(i=>String(i.cartId)===String(cartId));if(existing){if(stock&&existing.quantity+q>stock){alert("Cart quantity cannot exceed available stock.");return}existing.quantity+=q}else cart.push({cartId,productId:p.id,variantId:v?.id||null,name,price,stock,imageUrl:img,quantity:q,source:productSource(p),supplierId:p.supplierId||null,traceposProductId:p.traceposProductId||null});selectedQuantities[id]=1;saveCart();renderProducts();renderFeatured();renderCart();toast("Added to cart")};
window.increaseCartQty=cid=>{const i=cart.find(x=>String(x.cartId)===String(cid));if(!i)return;if(i.stock&&i.quantity>=Number(i.stock)){alert("The preview supports up to 99 units per line.");return}i.quantity++;saveCart();renderCart()};
window.decreaseCartQty=cid=>{const i=cart.find(x=>String(x.cartId)===String(cid));if(!i)return;i.quantity--;if(i.quantity<=0)cart=cart.filter(x=>String(x.cartId)!==String(cid));saveCart();renderCart()};
window.removeFromCart=cid=>{cart=cart.filter(x=>String(x.cartId)!==String(cid));saveCart();renderCart()};
function subtotal(){return cart.reduce((s,i)=>s+Number(i.price||0)*Number(i.quantity||1),0)}
function count(){return cart.reduce((s,i)=>s+Number(i.quantity||1),0)}
function renderMiniCart(){if(!miniCartItems||!miniCartTotal)return;if(!cart.length){miniCartItems.innerHTML='<div class="emptyState">Your cart is empty.</div>';miniCartTotal.textContent=formatNaira(0);return}miniCartItems.innerHTML=cart.map(i=>`<div class="miniCartItem"><img src="${normalizeImageUrl(i.imageUrl)}" onerror="this.src='runo-logo.png'"><div><strong>${i.name}</strong><span>${formatNaira(i.price)} x ${i.quantity}</span></div><button onclick="removeFromCart('${i.cartId}')" type="button">×</button></div>`).join("");miniCartTotal.textContent=formatNaira(subtotal())}
function renderCart(){const c=count();if(cartCount)cartCount.textContent=c;if(navCartCount)navCartCount.textContent=c;if(floatingCartCount)floatingCartCount.textContent=c;if(bottomCartCount)bottomCartCount.textContent=c;if(!cart.length){if(cartItems)cartItems.innerHTML='<div class="emptyState">Your cart is empty.</div>';if(checkoutPreview)checkoutPreview.innerHTML='<div class="emptyState">No item selected yet.</div>';if(cartTotal)cartTotal.textContent=formatNaira(0);if(checkoutTotal)checkoutTotal.textContent=formatNaira(0);renderMiniCart();return}if(cartItems)cartItems.innerHTML=cart.map(i=>`<div class="cartItem"><div><strong>${i.name}</strong><br><span>${formatNaira(i.price)} x ${i.quantity}</span><br><span>Subtotal: ${formatNaira(i.price*i.quantity)}</span></div><div class="cartControls"><button onclick="decreaseCartQty('${i.cartId}')" type="button">−</button><span>${i.quantity}</span><button onclick="increaseCartQty('${i.cartId}')" type="button">+</button><button class="removeBtn" onclick="removeFromCart('${i.cartId}')" type="button">×</button></div></div>`).join("");if(checkoutPreview)checkoutPreview.innerHTML=cart.map(i=>`<div class="previewItem"><span>${i.name} x ${i.quantity}</span><strong>${formatNaira(i.price*i.quantity)}</strong></div>`).join("");if(cartTotal)cartTotal.textContent=formatNaira(subtotal());if(checkoutTotal)checkoutTotal.textContent=formatNaira(subtotal());renderMiniCart()}
function openMiniCart(){miniCart?.classList.add("open");miniCartOverlay?.classList.add("show")}function closeMiniCart(){miniCart?.classList.remove("open");miniCartOverlay?.classList.remove("show")}

window.adjustModalQuantity = delta => (delta > 0 ? window.increaseProductQty : window.decreaseProductQty)(activeModalProductId);
function galleryImages(p){const v=getSelectedVariant(p);return [...new Set([v?.imageUrl,p.imageUrl,p.image,...(p.galleryImages||[]),...(v?.galleryImages||[])].filter(Boolean).map(normalizeImageUrl))]}
function ensureModal(){if(document.getElementById("productModalOverlay"))return;const m=document.createElement("div");m.id="productModalOverlay";m.className="productModalOverlay";m.innerHTML=`<div class="productModal"><button class="productModalClose" onclick="closeProductModal()" type="button">×</button><div class="productModalGallery"><button class="galleryArrow left" onclick="changeProductModalImage(-1)" type="button">‹</button><img id="productModalImage" src="runo-logo.png" onerror="this.src='runo-logo.png'"><button class="galleryArrow right" onclick="changeProductModalImage(1)" type="button">›</button><div id="productModalDots" class="productModalDots"></div></div><div class="productModalInfo"><span id="productModalCategory" class="categoryTag"></span><h2 id="productModalName"></h2><p id="productModalDescription"></p><div id="productModalVariantBox"></div><p id="productModalPrice" class="price"></p><p id="productModalStock" class="stockText"></p><div class="quantityRow modalQtyRow"><button class="qtyBtn" onclick="adjustModalQuantity(-1)" type="button">−</button><div id="productModalQty" class="qtyDisplay">1</div><button class="qtyBtn" onclick="adjustModalQuantity(1)" type="button">+</button></div><button id="productModalAddBtn" class="btn addBtn" type="button">Add to Cart</button></div></div>`;document.body.appendChild(m);m.addEventListener("click",e=>{if(e.target.id==="productModalOverlay")closeProductModal()})}
function renderModalImage(p){const imgs=galleryImages(p),img=imgs[activeModalImageIndex]||imgs[0]||"runo-logo.png";document.getElementById("productModalImage").src=img;document.getElementById("productModalDots").innerHTML=imgs.map((_,i)=>`<button class="${i===activeModalImageIndex?'active':''}" onclick="setProductModalImage(${i})" type="button"></button>`).join("")}
window.openProductModal=id=>{const viewed=products.find(x=>String(x.id)===String(id));if(viewed)rememberViewed(viewed);ensureModal();activeModalProductId=id;activeModalImageIndex=0;refreshProductModal();document.getElementById("productModalOverlay").classList.add("show")};window.closeProductModal=()=>document.getElementById("productModalOverlay")?.classList.remove("show");window.changeProductModalImage=d=>{const p=products.find(x=>String(x.id)===String(activeModalProductId));if(!p)return;const imgs=galleryImages(p);activeModalImageIndex=(activeModalImageIndex+d+imgs.length)%imgs.length;renderModalImage(p)};window.setProductModalImage=i=>{const p=products.find(x=>String(x.id)===String(activeModalProductId));if(!p)return;activeModalImageIndex=i;renderModalImage(p)};window.refreshProductModal=()=>{const p=products.find(x=>String(x.id)===String(activeModalProductId));if(!p)return;const v=getSelectedVariant(p),q=getSelectedQuantity(p.id),price=v?Number(v.price||0):Number(p.price||0),stock=v?Number(v.stock||0):Number(p.stock||0),label=p.variantLabel||"Option";document.getElementById("productModalCategory").textContent=p.category||"Product";document.getElementById("productModalName").textContent=v?`${p.name} - ${v.name}`:p.name;document.getElementById("productModalDescription").textContent=p.productNote||p.description||"Fresh, affordable and reliable groceries from Runo Farms.";document.getElementById("productModalPrice").textContent=price>1?formatNaira(price):"Price being confirmed";document.getElementById("productModalStock").textContent=stock>0?`Available Ask about availability`:"Out of Stock";document.getElementById("productModalQty").textContent=q;document.getElementById("productModalVariantBox").innerHTML=p.hasVariants&&availableVariants(p).length?`<div class="variantBox"><label>Select ${label}</label><select onchange="selectVariant('${p.id}',this.value)">${availableVariants(p).map(x=>`<option value="${x.id}" ${v?.id===x.id?"selected":""}>${x.name} — ${Number(x.price)>1?formatNaira(Number(x.price)):"Price being confirmed"}</option>`).join("")}</select></div>`:(p.packSize?`<p class="productPackSize">Size: ${p.packSize}</p>`:"");const btn=document.getElementById("productModalAddBtn");btn.disabled=stock<=0||price<=1;btn.textContent=price<=1?"Price unavailable":stock<=0?"Out of Stock":`Add ${q} to Cart`;btn.onclick=()=>{addToCart(p.id);refreshProductModal()};renderModalImage(p)};

function submitFarmersMarket(event){
  event.preventDefault();
  const fields = [["Name", "fmName"], ["Phone", "fmPhone"], ["Address", "fmAddress"], ["Shopping list", "fmList"], ["Budget", "fmBudget"], ["Requested date", "fmDate"], ["Notes", "fmNotes"]];
  const message = ["Runo Farms market request", ...fields.map(([label, id]) => `${label}: ${document.getElementById(id).value.trim()}`)].join("\n");
  const primary = document.getElementById("fmPrimaryWhatsApp");
  primary.href = `https://wa.me/2348137216136?text=${encodeURIComponent(message)}`;
  document.getElementById("fmWhatsAppActions").style.display = "block";
  document.getElementById("fmBackupWhatsApp")?.remove();
  toast("Your list is ready. Select WhatsApp to send it.");
}
document.querySelectorAll(".catalogueSourceBtn").forEach(btn=>btn.addEventListener("click",()=>{
  currentSource=btn.dataset.source==="wholesale"?"wholesale":"fresh";
  currentCategory="all";
  remoteSearchResults=null;
  if(searchInput)searchInput.value="";
  updateSourceUi();
  renderCategoryFilters();
  renderProducts();
  const url=new URL(location.href);
  url.searchParams.set("source",currentSource);
  url.searchParams.delete("category");
  history.replaceState({}, "", url);
}));
categoryFilters?.addEventListener("click",event=>{
  const b=event.target.closest(".filter");
  if(!b||!categoryFilters.contains(b))return;
  currentCategory=b.dataset.category||"all";
  renderCategoryFilters();
  renderProducts();
});
searchInput?.addEventListener("input", () => {
  renderProducts();
  const status = document.getElementById("catalogueSearchStatus");
  if (status) status.textContent = searchInput.value.trim() ? `${getFiltered().length} matching products` : "Search the Runo Farms catalogue.";
});
clearCartBtn?.addEventListener("click",()=>{cart=[];saveCart();renderCart()});floatingCartBtn?.addEventListener("click",openMiniCart);bottomCartBtn?.addEventListener("click",openMiniCart);closeMiniCartBtn?.addEventListener("click",closeMiniCart);miniCartOverlay?.addEventListener("click",closeMiniCart);mobileMenuBtn?.addEventListener("click",()=>{mainNav?.classList.toggle("open");mobileMenuBtn.setAttribute("aria-expanded",String(mainNav?.classList.contains("open")))});mainNav?.querySelectorAll("a").forEach(a=>a.addEventListener("click",()=>{mainNav?.classList.remove("open");mobileMenuBtn?.setAttribute("aria-expanded","false")}));farmersMarketForm?.addEventListener("submit",submitFarmersMarket);

export function getCartForCheckout(){return cart}export function getCartSubtotalForCheckout(){return subtotal()}export function getCartTotalForCheckout(){return subtotal()}export function clearCartAfterOrder(){cart=[];saveCart();renderCart()}
function ensureCustomerNavigation(){const mainNav=document.getElementById("mainNav");if(!mainNav)return;if(!mainNav.querySelector('a[href="dispatch.html"]')){const link=document.createElement("a");link.href="dispatch.html";link.textContent="Dispatch";mainNav.appendChild(link)}if(!mainNav.querySelector('a[href="account.html"]')){const link=document.createElement("a");link.href="account.html";link.textContent="Account";mainNav.appendChild(link)}}
ensureCustomerNavigation();
initHeroSlider();loadProducts();renderCart();
