import mongoose,{Schema} from "mongoose";
const moderationEntrySchema=new Schema({
 status:{type:String,enum:["approved","rejected","hidden"],required:true},
 note:{type:String,trim:true,maxlength:500,default:""},
 changedAt:{type:Date,required:true,default:Date.now},
 changedBy:{type:Schema.Types.ObjectId,ref:"User",required:true},
},{_id:false});
const reviewSchema=new Schema({
 userId:{type:Schema.Types.ObjectId,ref:"User",required:true,index:true},
 productId:{type:Schema.Types.ObjectId,ref:"Product",required:true,index:true},
 rating:{type:Number,required:true,min:1,max:5},title:{type:String,required:true,trim:true,maxlength:80},comment:{type:String,required:true,trim:true,minlength:20,maxlength:1200},
 status:{type:String,enum:["pending","approved","rejected","hidden"],default:"pending",index:true},
 moderationHistory:{type:[moderationEntrySchema],default:[]},
 helpfulCount:{type:Number,default:0,min:0},
 helpfulBy:{type:[{type:Schema.Types.ObjectId,ref:"User"}],default:[]},
},{timestamps:true});
reviewSchema.index({userId:1,productId:1},{unique:true});
reviewSchema.index({status:1,createdAt:-1});
reviewSchema.index({productId:1,status:1,helpfulCount:-1});
export const Review=mongoose.models.Review || mongoose.model("Review",reviewSchema);
