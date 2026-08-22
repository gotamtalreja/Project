import mongoose from 'mongoose';

const connectDB = async (): Promise<void> => {
    try {
        const mongoURI = process.env.MONGODB_URI || 'mongodb://localhost:27017/student-showcase';

        await mongoose.connect(mongoURI, { dbName: 'student-showcase' });
        console.log(`✅ MongoDB connected successfully (database: ${mongoose.connection.name})`);
    } catch (error) {
        console.error('❌ MongoDB connection error:', error);
        process.exit(1);
    }
};

export default connectDB;
