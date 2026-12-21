// Synthetic records only. Keep fixture dates relative to the preview date.
export function demoAuthors(asOf) {
  const ago = days => new Date(Date.parse(asOf) - days * 86400000).toISOString().slice(0,10);
  function book(id, title, genre, mrp, age, copies, earned, payments, platforms = ['Amazon', 'Flipkart', 'BookLeaf']) {
    const payouts = payments.map(([days, amount]) => ({date: ago(days), amount}));
    return {
      id: 'B' + id, title, isbn: '9780000000' + String(id).padStart(3,'0'), genre, mrp,
      status: age == null ? 'In production' : 'Published', publishedOn: age == null ? null : ago(age),
      platforms: age == null ? [] : platforms, copies, earned,
      paid: payouts.reduce((sum,p)=>sum+p.amount,0), lastPayout: payouts[0]?.date ?? null, payouts
    };
  }
  function author(id, name, city, books) {
    return {id:'A'+id, name, city, email:name.split(' ')[0].toLowerCase()+'@example.test', books};
  }
  return [
    author(1, 'Ananya Rao', 'Bengaluru', [
      book(1,'Where the River Turns','Literary fiction',399,398,842,33680,[[31,8600],[124,9100],[209,7000]]),
      book(2,'A Sky Full of Letters','Poetry',249,260,516,15480,[[54,9000],[146,6480]]),
      book(3,'The Last Monsoon','Short stories',349,48,210,7350,[],['Amazon','BookLeaf']),
      book(4,'Postcards from Home','Memoir',299,null,0,0,[])
    ]),
    author(2,'Kabir Mehta','Mumbai',[
      book(5,'The Quiet City','Fiction',449,412,1062,47790,[[122,19000],[206,12500]]),
      book(6,'Between Stations','Travel',349,194,255,8925,[[29,8925]])
    ]),
    author(3,'Ishita Sen','Kolkata',[book(7,'Fields of Gold','Poetry',299,313,680,20400,[[47,10400],[130,10000]])]),
    author(4,'Rohan Das','Delhi',[book(8,'The Blue Hour','Mystery',399,112,180,7200,[])]),
    author(5,'Meera Nair','Bengaluru',[book(9,'Under the Neem Tree','Fiction',329,64,304,10032,[])]),
    author(6,'Dev Shah','Mumbai',[book(10,'A Little Further','Travel',299,null,0,0,[])])
  ];
}
