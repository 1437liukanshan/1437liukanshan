export type Message={role:'user'|'companion',text:string}
export type ReplyProvider=(history:readonly Message[],signal:AbortSignal)=>Promise<string>
export const lessonInvitationOpening='谢谢！我抄到“欲买桂花同载酒”了，老师刚才圈的是哪三个字？'

const topics=[
  {match:/桂花|刘过|少年游|唐多令|板书|黑板|南楼/,first:'老师圈的是“终不似”。桂花和酒都还能买到，可他已经不是当年的少年了。',next:'你看前面那个“又”字。中秋年年都来，他却隔了二十年才回来。'},
  {match:/数学|作业|黑板|这道题|导数|函数/,first:'我刚抄到第二行就跟丢了。你卡在哪一步？我们对一下草稿。',next:'那我们把题里的条件圈出来，一条一条看。我把草稿纸往你那边挪一点。'},
  {match:/围巾|冬天|冷|保暖/,first:'你发现啦？早上骑车风大，我绕了两圈才出门。靠窗那边是不是有点冷？',next:'那我下课陪你去走廊晒会儿太阳。靠窗这排，下午最先暖起来。'},
  {match:/困|累|紧张|烦|难过|不开心/,first:'嗯，我听着呢。是今天有件事特别累，还是这几天一直都这样？',next:'那先在这儿歇一会儿。我帮你记着黑板讲到哪了。'},
  {match:/下课|放学|操场|打球/,first:'下课一起去操场吧？我想从梧桐树那边绕一圈。',next:'说定了。铃一响我在后门等你，带上水杯。'},
  {match:/五子棋|下棋|摸鱼/,first:'棋谱还夹在我数学书里呢。你喜欢先手，还是喜欢看我先落哪儿？',next:'那我记住啦。等下课咱们找张方格纸，安安静静下一盘。'}
]

export const localReply:ReplyProvider=async history=>{
  const turns=history.filter(m=>m.role==='user')
  const text=turns.at(-1)?.text??''
  const invited=history[0]?.text===lessonInvitationOpening
  const topic=topics.find(t=>t.match.test(text))
  if(topic)return turns.slice(0,-1).some(m=>topic.match.test(m.text))?topic.next:topic.first
  if(/^(你好|嗨|在吗|嘿)[呀啊吗！!？?。\s]*$/.test(text))return invited?'嘿，小点声。我用笔指给你看，就是这儿。':'在呢。你拍得好轻，我还以为是窗帘蹭了一下。怎么啦？'
  if(invited && turns.length===1){
    if(/没|不清楚|不知道/.test(text))return '那我们先空一行，听老师讲完，再找前排借笔记补上。'
    if(/^(嗯|看清|看到|好|是|对)/.test(text))return '太好了！你指一下是哪一行？我把笔记摊开。'
  }
  if(/谢谢|多谢/.test(text))return '跟前桌还客气什么。小声点，老师要转过来了。'
  if(/^(好|行|嗯|对|可以|是的|愿意)/.test(text)){
    for(const previous of turns.slice(0,-1).reverse()){
      const lastTopic=topics.find(t=>t.match.test(previous.text))
      if(lastTopic)return lastTopic.next
    }
  }
  const excerpt=Array.from(text).slice(0,24).join('')
  return turns.length%2===1
    ? '你说的「'+excerpt+(excerpt===text?'':'…')+'」，我听到了。是哪一件事让你想到这个的？'
    : '原来你还在想这个。你接着说，我把耳朵转过来了。'
}
